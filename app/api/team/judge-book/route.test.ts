import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/lib/server/test-support/fake-firestore";

// Token verification and the Admin Firestore are mocked, as in the other team routes' tests.
const mocks = vi.hoisted(() => ({ verify: vi.fn(), problem: vi.fn(), db: vi.fn() }));
vi.mock("@/lib/server/require-user", () => ({ verifyBearerToken: mocks.verify, serverSignInProblem: mocks.problem }));
vi.mock("@/lib/server/owner-admin", () => ({ isPlatformOwnerToken: () => false }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: mocks.db, getAdminFirestoreRest: () => null }));

import { POST } from "@/app/api/team/judge-book/route";

const req = (body: unknown) => new Request("http://localhost/api/team/judge-book", { method: "POST", headers: { authorization: "Bearer x", "content-type": "application/json" }, body: JSON.stringify(body) });

let fake: FakeFirestore;
beforeEach(() => {
  fake = new FakeFirestore();
  mocks.verify.mockReset().mockResolvedValue({ uid: "u1", name: "Ann", email: "ann@example.com" });
  mocks.problem.mockReset().mockReturnValue(null);
  mocks.db.mockReset().mockReturnValue(fake.asFirestore());
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/team/judge-book", () => {
  it("answers 401 with no valid token and 503 when the server is not configured", async () => {
    mocks.verify.mockResolvedValue(null);
    expect((await POST(req({ program: "frc" }))).status).toBe(401);
    mocks.verify.mockResolvedValue({ uid: "u1" });
    mocks.db.mockReturnValue(null);
    expect((await POST(req({ program: "frc" }))).status).toBe(503);
  });

  it("works with the memberships switch OFF or missing (production today): the user's pointer is enough", async () => {
    fake.seed("appSettings/global", { membershipsEnabled: false });
    fake.seed("teams/T1", { name: "T1" });
    fake.seed("users/u1", { name: "Ann", teamId: "T1", role: "judge_awards", isTeamAdmin: false });
    const res = await POST(req({ program: "frc", teamId: "T1", action: "create", cards: [{ prompt: "Q" }] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, added: 1 });
    expect((fake.read("teams/T1") as { judgeBookCards: unknown[] }).judgeBookCards).toHaveLength(1);
  });

  it("answers with the flow's code and message, and a 400 for a missing or unknown program", async () => {
    fake.seed("teams/T1", { name: "T1" });
    fake.seed("users/u1", { name: "Ann", teamId: "T1", role: "scout" });
    const refused = await POST(req({ program: "frc", teamId: "T1", action: "create", cards: [{ prompt: "Q" }] }));
    expect(refused.status).toBe(403);
    expect((await refused.json()).code).toBe("not_editor");
    expect((await POST(req({ teamId: "T1", action: "delete", cardId: "x" }))).status).toBe(400);
    expect((await POST(req({ program: "xyz", teamId: "T1", action: "delete", cardId: "x" }))).status).toBe(400);
  });
});
