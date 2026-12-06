import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/lib/server/test-support/fake-firestore";

// Token verification and the Admin SDK are mocked: this is the route's own rule, who counts as an admin in which program.
const mocks = vi.hoisted(() => ({ verify: vi.fn(), db: vi.fn() }));
vi.mock("@/lib/server/require-user", () => ({ verifyBearerToken: mocks.verify, serverSignInProblem: () => null }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: mocks.db }));

import { GET } from "@/app/api/admin/setup-check/route";

const call = (query = "") => GET(new Request(`http://localhost/api/admin/setup-check${query}`, { headers: { authorization: "Bearer x" } }));
const json = async (r: Response) => (await r.json()) as Record<string, unknown>;

let fake: FakeFirestore;
beforeEach(() => {
  fake = new FakeFirestore();
  mocks.verify.mockReset().mockResolvedValue({ uid: "u1", email: "u1@example.org", email_verified: true });
  mocks.db.mockReset().mockImplementation(() => fake.asFirestore());
});

describe("GET /api/admin/setup-check", () => {
  it("answers 401 without a valid token", async () => {
    mocks.verify.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });

  it("an unknown program is a 400", async () => {
    const res = await call("?program=nope");
    expect(res.status).toBe(400);
    expect((await json(res)).error).toBe("Unknown program.");
  });

  it("with no program it behaves as before: the FRC user document decides", async () => {
    expect((await call()).status).toBe(403);
    fake.seed("users/u1", { isTeamAdmin: true });
    const res = await call();
    expect(res.status).toBe(200);
    expect((await json(res)).ok).toBe(true);
  });

  it("the legacy coach role still counts for FRC", async () => {
    fake.seed("users/u1", { role: "Coach" });
    expect((await call("?program=frc")).status).toBe(200);
  });

  it("FTC reads the FTC user document by its own admin field", async () => {
    expect((await call("?program=ftc")).status).toBe(403);
    fake.seed("programs/ftc/users/u1", { isAdmin: true });
    expect((await call("?program=ftc")).status).toBe(200);
  });

  it("an admin of one program is not an admin of the other", async () => {
    fake.seed("users/u1", { isTeamAdmin: true });
    expect((await call("?program=ftc")).status).toBe(403);
    fake.seed("programs/ftc/users/u1", { isAdmin: true });
    fake.seed("users/u1", { isTeamAdmin: false });
    expect((await call("?program=frc")).status).toBe(403);
  });

  it("a member who is not an admin is refused in both programs", async () => {
    fake.seed("users/u1", { isTeamAdmin: false, role: "scout" });
    fake.seed("programs/ftc/users/u1", { isAdmin: false });
    expect((await call("?program=frc")).status).toBe(403);
    expect((await call("?program=ftc")).status).toBe(403);
  });

  it("returns names and descriptions only, never a value", async () => {
    fake.seed("users/u1", { isTeamAdmin: true });
    const body = await json(await call());
    for (const item of [...(body.missing as object[]), ...(body.optionalOff as object[])]) expect(Object.keys(item).sort()).toEqual(["group", "name", "purpose", "whenMissing"]);
  });
});
