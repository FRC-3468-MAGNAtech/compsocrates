import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/lib/server/test-support/fake-firestore";

// Token verification and the Admin SDK are mocked: this is the route's own rule, which program's accounts the Recovery list reads.
const mocks = vi.hoisted(() => ({ verify: vi.fn(), db: vi.fn() }));
vi.mock("@/lib/server/require-user", () => ({ verifyBearerToken: mocks.verify, serverSignInProblem: () => null }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: mocks.db }));
vi.mock("@/lib/server/owner-admin", () => ({ isPlatformOwnerToken: (d: { platformOwner?: boolean }) => d.platformOwner === true }));

import { GET } from "@/app/api/admin/teams/route";

const call = (query = "") => GET(new Request(`http://localhost/api/admin/teams${query}`, { headers: { authorization: "Bearer x" } }));
const json = async (r: Response) => (await r.json()) as { ok: boolean; code?: string; teams?: Record<string, unknown>[] };
const asOwner = () => mocks.verify.mockResolvedValue({ uid: "platform", platformOwner: true });

let fake: FakeFirestore;

/** Two FTC accounts (ids are mixed case) and one FRC account (CS field names, upper-case code, a legacy coach). */
beforeEach(() => {
  fake = new FakeFirestore();
  mocks.verify.mockReset();
  mocks.db.mockReset().mockImplementation(() => fake.asFirestore());
  fake.seed("programs/ftc/teams/aB3", { number: 35794, name: "Robo", ownerUid: "o1", accountName: "Robo Club" });
  fake.seed("programs/ftc/teams/cD4", { number: 1200, name: "Bots", ownerUid: "o2" });
  fake.seed("programs/ftc/users/o1", { name: "Olive", email: "o1@example.org", teamId: "aB3", isAdmin: true, isOwner: true });
  fake.seed("programs/ftc/users/a1", { name: "Ada", email: "a1@example.org", teamId: "aB3", isAdmin: true });
  fake.seed("programs/ftc/users/s1", { name: "Sam", teamId: "aB3", isAdmin: false });
  fake.seed("programs/ftc/users/o2", { name: "Otto", teamId: "cD4", isAdmin: true, isOwner: true });
  fake.seed("teams/MAGNA1", { teamNumber: "3468", teamName: "Magna", verifiedOwnerId: "f1" });
  fake.seed("users/f1", { displayName: "Fran", email: "f1@example.org", teamId: "MAGNA1", isTeamAdmin: true });
  fake.seed("users/c1", { displayName: "Coach", teamId: "magna1", role: "coach" });
  fake.seed("users/m1", { displayName: "Member", teamId: "MAGNA1" });
});

describe("GET /api/admin/teams", () => {
  it("answers 401 without a token and 403 for anyone but the platform owner", async () => {
    mocks.verify.mockResolvedValue(null);
    expect((await call("?program=ftc")).status).toBe(401);
    mocks.verify.mockResolvedValue({ uid: "someone" });
    expect((await call("?program=ftc")).status).toBe(403);
  });

  it("an unknown program is a 400", async () => {
    asOwner();
    const res = await call("?program=nope");
    expect(res.status).toBe(400);
    expect((await json(res)).code).toBe("unknown_program");
  });

  it("FTC: lists only the FTC accounts, each with its owner and admins (not the non-admin), sorted by team number", async () => {
    asOwner();
    const res = await call("?program=ftc");
    expect(res.status).toBe(200);
    const { teams } = await json(res);
    expect(teams?.map((t) => t.teamId)).toEqual(["cD4", "aB3"]);
    expect(teams?.[1]).toMatchObject({ teamId: "aB3", accountName: "Robo Club", teamNumber: 35794, teamName: "Robo", ownerUid: "o1", ownerName: "Olive" });
    expect((teams?.[1].admins as { uid: string }[]).map((a) => a.uid).sort()).toEqual(["a1", "o1"]);
    expect(JSON.stringify(teams)).not.toContain("Fran");
  });

  it("FRC (no program, as an older open page asks): the CS accounts, the legacy coach counts as an admin, matched across letter case", async () => {
    asOwner();
    const { teams } = await json(await call());
    expect(teams).toHaveLength(1);
    expect(teams?.[0]).toMatchObject({ teamId: "MAGNA1", teamNumber: 3468, teamName: "Magna", ownerUid: "f1", ownerName: "Fran" });
    expect((teams?.[0].admins as { uid: string }[]).map((a) => a.uid).sort()).toEqual(["c1", "f1"]);
    expect(JSON.stringify(teams)).not.toContain("Robo");
  });

  it("FRC named explicitly is the same list as no program", async () => {
    asOwner();
    expect(await json(await call("?program=frc"))).toEqual(await json(await call()));
  });
});
