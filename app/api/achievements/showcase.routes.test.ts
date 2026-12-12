import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/lib/server/test-support/fake-firestore";

// Same harness as achievements.routes.test.ts: token verification, the owner check and the Admin Firestore are mocked; the wiring, validation, version check and
// audit entry run for real over an in-memory Firestore. No emulator, no network.
const mocks = vi.hoisted(() => ({ verify: vi.fn(), problem: vi.fn(), db: vi.fn() }));
vi.mock("@/lib/server/require-user", () => ({ verifyBearerToken: mocks.verify, serverSignInProblem: mocks.problem }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: mocks.db, getAdminFirestoreRest: () => null }));
vi.mock("@/lib/server/owner-admin", () => ({ isPlatformOwnerToken: (d: { uid?: string }) => d.uid === "owner" }));

import { GET, PUT } from "@/app/api/achievements/showcase/route";
import { DEFAULT_SHOWCASE_WEIGHTS } from "@/lib/achievements/showcase";

const get = (program: string | null) => GET(new Request(`http://localhost/api/achievements/showcase${program ? `?program=${program}` : ""}`, { headers: { authorization: "Bearer x" } }));
const put = (body: unknown, raw?: string) => PUT(new Request("http://localhost/api/achievements/showcase", { method: "PUT", headers: { authorization: "Bearer x", "content-type": "application/json" }, body: raw ?? JSON.stringify(body) }));
const signIn = (uid: string) => mocks.verify.mockResolvedValue({ uid, name: `Name ${uid}`, email: "private@example.test" });
const save = (over: Record<string, unknown> = {}) => ({ program: "frc", expectedVersion: 0, eligibleRoles: ["match-scout", "pit-scout"], includeUids: ["lead1"], excludeUids: ["m2"], weights: DEFAULT_SHOWCASE_WEIGHTS, minSessions: 4, ...over });

let fake: FakeFirestore;
beforeEach(() => {
  fake = new FakeFirestore();
  fake.seed("users/admin1", { displayName: "Alpha Admin", teamId: "ALPHA", isTeamAdmin: true });
  fake.seed("users/member1", { displayName: "Alpha Member", teamId: "ALPHA" });
  fake.seed("users/admin2", { displayName: "Beta Admin", teamId: "BETA", isTeamAdmin: true });
  fake.seed("users/noteam", { displayName: "No Team", teamId: "" });
  fake.seed("programs/ftc/users/ftcadmin", { name: "Zed Admin", teamId: "ZED", isAdmin: true, primaryRole: "match-scout", secondaryRoles: [] });
  mocks.verify.mockReset();
  mocks.problem.mockReset().mockReturnValue(null);
  mocks.db.mockReset().mockImplementation(() => fake.asFirestore());
});

describe("access", () => {
  it("401 with no token, on read and write", async () => {
    mocks.verify.mockResolvedValue(null);
    expect((await get("frc")).status).toBe(401);
    expect((await put(save())).status).toBe(401);
  });
  it("the program is required and must be a program", async () => {
    signIn("member1");
    expect((await get(null)).status).toBe(400);
    expect((await get("zzz")).status).toBe(400);
  });
  it("a team member reads the settings (default: Match Scout only) but may not edit; no team gets the defaults", async () => {
    signIn("member1");
    const res = await get("frc");
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ ok: true, teamId: "ALPHA", canEdit: false, settings: { version: 0, eligibleRoles: ["match-scout"], minSessions: 3 } });
    signIn("noteam");
    expect(await (await get("frc")).json()).toMatchObject({ teamId: null, canEdit: false });
    signIn("member1");
    expect((await put(save())).status).toBe(403);
  });
  it("a person with no team cannot write", async () => {
    signIn("noteam");
    expect((await put(save())).status).toBe(403);
  });
});

describe("saving", () => {
  it("an admin saves for their own team (never a team named in the request), the version goes up and the audit entry names counts, not people", async () => {
    signIn("admin1");
    const res = await put(save({ teamId: "BETA" }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.teamId).toBe("ALPHA");
    expect(body.settings).toMatchObject({ version: 1, eligibleRoles: ["match-scout", "pit-scout"], includeUids: ["lead1"], excludeUids: ["m2"], minSessions: 4, updatedBy: "admin1" });
    expect(fake.read("teams/ALPHA/showcaseConfig/main")).toMatchObject({ version: 1 });
    expect(fake.read("teams/BETA/showcaseConfig/main")).toBeUndefined();
    const auditIds = fake.ids("auditLog");
    expect(auditIds).toHaveLength(1);
    const entry = fake.read(`auditLog/${auditIds[0]}`) as { action: string; after: Record<string, unknown> };
    expect(entry).toMatchObject({ teamId: "ALPHA", uid: "admin1", action: "edit-showcase" });
    expect(entry.after).toMatchObject({ included: 1, excluded: 1 });
    expect(JSON.stringify(entry)).not.toContain("lead1");
    signIn("member1");
    expect(await (await get("frc")).json()).toMatchObject({ settings: { version: 1, minSessions: 4 } });
  });
  it("the other program writes under its own prefix", async () => {
    signIn("ftcadmin");
    const res = await put(save({ program: "ftc" }));
    expect(res.status).toBe(200);
    expect(fake.read("programs/ftc/teams/ZED/showcaseConfig/main")).toMatchObject({ version: 1 });
    expect(fake.read("teams/ZED/showcaseConfig/main")).toBeUndefined();
  });
  it("a stale version is a 409 with the latest settings", async () => {
    signIn("admin1");
    expect((await put(save())).status).toBe(200);
    const res = await put(save({ expectedVersion: 0 }));
    expect(res.status).toBe(409);
    expect((await res.json()).settings).toMatchObject({ version: 1 });
  });
  it("a bad submission is a 400 and writes nothing", async () => {
    signIn("admin1");
    for (const bad of [save({ eligibleRoles: [] }), save({ weights: { trialAccuracy: 5 } }), save({ minSessions: -1 }), save({ expectedVersion: "0" })]) {
      expect((await put(bad)).status).toBe(400);
    }
    expect((await put(null, "{not json")).status).toBe(400);
    expect(fake.read("teams/ALPHA/showcaseConfig/main")).toBeUndefined();
  });
  it("the platform owner is still bound to their own team's document (no team named in the request is trusted)", async () => {
    signIn("owner");
    expect((await put(save())).status).toBe(403);
  });
});
