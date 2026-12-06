import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/lib/server/test-support/fake-firestore";

// T-046: the mentor recommendations and the season-winner record. Same harness as showcase.routes.test.ts: token verification, the owner check and the Admin Firestore are mocked;
// the wiring, validation and writes run for real over an in-memory Firestore. The FTC namespace is used because its user documents carry `primaryRole` directly.
const mocks = vi.hoisted(() => ({ verify: vi.fn(), problem: vi.fn(), db: vi.fn() }));
vi.mock("@/lib/server/require-user", () => ({ verifyBearerToken: mocks.verify, serverSignInProblem: mocks.problem }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: mocks.db, getAdminFirestoreRest: () => null }));
vi.mock("@/lib/server/owner-admin", () => ({ isPlatformOwnerToken: (d: { uid?: string }) => d.uid === "owner" }));

import { DELETE, GET, POST, PUT } from "@/app/api/achievements/showcase/records/route";

const URL_BASE = "http://localhost/api/achievements/showcase/records";
const headers = { authorization: "Bearer x", "content-type": "application/json" };
const get = (query: string) => GET(new Request(`${URL_BASE}${query}`, { headers }));
const send = (method: "PUT" | "POST" | "DELETE", body: unknown, raw?: string) => {
  const fn = method === "PUT" ? PUT : method === "POST" ? POST : DELETE;
  return fn(new Request(URL_BASE, { method, headers, body: raw ?? JSON.stringify(body) }));
};
const signIn = (uid: string) => mocks.verify.mockResolvedValue({ uid, name: `Name ${uid}`, email: "private@example.test" });
const recommend = (scoutUids: unknown, over: Record<string, unknown> = {}) => send("PUT", { program: "ftc", seasonId: "biobuzz", scoutUids, ...over });

const user = (name: string, teamId: string, primaryRole: string, isAdmin = false) => ({ name, teamId, primaryRole, secondaryRoles: [], isAdmin });
const REC = "programs/ftc/teams/ZED/showcaseRecommendations";
const WIN = "programs/ftc/teams/ZED/showcaseWinners";

let fake: FakeFirestore;
beforeEach(() => {
  fake = new FakeFirestore();
  fake.seed("programs/ftc/users/mentor", user("Mentor", "ZED", "team-mentor"));
  fake.seed("programs/ftc/users/coach", user("Coach", "ZED", "team-coach"));
  fake.seed("programs/ftc/users/s1", user("Scout One", "ZED", "match-scout"));
  fake.seed("programs/ftc/users/s2", user("Scout Two", "ZED", "match-scout"));
  fake.seed("programs/ftc/users/s3", user("Scout Three", "ZED", "match-scout"));
  fake.seed("programs/ftc/users/s4", user("Scout Four", "ZED", "match-scout"));
  fake.seed("programs/ftc/users/admin", user("Admin", "ZED", "match-scout", true));
  fake.seed("programs/ftc/users/other", user("Other Team Scout", "OTHER", "match-scout"));
  fake.seed("programs/ftc/users/otherMentor", user("Other Mentor", "OTHER", "team-mentor"));
  fake.seed("programs/ftc/users/noteam", user("No Team", "", "team-mentor"));
  mocks.verify.mockReset();
  mocks.problem.mockReset().mockReturnValue(null);
  mocks.db.mockReset().mockImplementation(() => fake.asFirestore());
});

describe("access and reading", () => {
  it("401 with no token, on every method", async () => {
    mocks.verify.mockResolvedValue(null);
    expect((await get("?program=ftc&season=biobuzz")).status).toBe(401);
    expect((await recommend(["s1"])).status).toBe(401);
    expect((await send("POST", { program: "ftc", seasonId: "biobuzz", uid: "s1" })).status).toBe(401);
    expect((await send("DELETE", { program: "ftc", seasonId: "biobuzz" })).status).toBe(401);
  });
  it("the program and the season are required", async () => {
    signIn("s1");
    expect((await get("?season=biobuzz")).status).toBe(400);
    expect((await get("?program=zzz&season=biobuzz")).status).toBe(400);
    expect((await get("?program=ftc")).status).toBe(400);
    expect((await get("?program=ftc&season=a/b")).status).toBe(400);
  });
  it("a person with no team reads nothing and cannot recommend", async () => {
    signIn("noteam");
    expect(await (await get("?program=ftc&season=biobuzz")).json()).toMatchObject({ ok: true, teamId: null, recommended: [], mine: [], canRecommend: false, winners: [] });
    expect((await recommend(["s1"])).status).toBe(403);
  });
  it("a scout learns whether they may recommend (no) and a mentor does (yes, by the default role list)", async () => {
    signIn("s1");
    expect(await (await get("?program=ftc&season=biobuzz")).json()).toMatchObject({ teamId: "ZED", canRecommend: false });
    signIn("mentor");
    expect(await (await get("?program=ftc&season=biobuzz")).json()).toMatchObject({ canRecommend: true });
  });
});

describe("recommending", () => {
  it("a mentor recommends up to 3 eligible scouts of their own team; teammates see the set but not who recommended", async () => {
    signIn("mentor");
    const res = await recommend(["s1", "s2"]);
    expect(res.status).toBe(200);
    expect(fake.read(`${REC}/biobuzz_mentor_s1`)).toMatchObject({ seasonId: "biobuzz", recommenderUid: "mentor", scoutUid: "s1" });
    expect(fake.read(`${REC}/biobuzz_mentor_s2`)).toMatchObject({ scoutUid: "s2" });
    expect(await (await get("?program=ftc&season=biobuzz")).json()).toMatchObject({ mine: ["s1", "s2"] });

    signIn("s3");
    const seen = await (await get("?program=ftc&season=biobuzz")).json();
    expect(seen.recommended.sort()).toEqual(["s1", "s2"]);
    expect(seen.mine).toEqual([]);
    expect(JSON.stringify(seen)).not.toContain("mentor");
  });
  it("sending a new list replaces the person's own recommendations for that season only", async () => {
    signIn("mentor");
    await recommend(["s1", "s2"]);
    fake.seed(`${REC}/rebuilt_mentor_s4`, { seasonId: "rebuilt", recommenderUid: "mentor", scoutUid: "s4" });
    signIn("coach");
    await recommend(["s2"]);
    signIn("mentor");
    expect((await recommend(["s3"])).status).toBe(200);
    expect(fake.read(`${REC}/biobuzz_mentor_s1`)).toBeUndefined();
    expect(fake.read(`${REC}/biobuzz_mentor_s2`)).toBeUndefined();
    expect(fake.read(`${REC}/biobuzz_mentor_s3`)).toBeDefined();
    expect(fake.read(`${REC}/rebuilt_mentor_s4`)).toBeDefined(); // another season is untouched
    expect(fake.read(`${REC}/biobuzz_coach_s2`)).toBeDefined(); // another recommender is untouched
    expect((await recommend([])).status).toBe(200); // an empty list clears
    expect(fake.read(`${REC}/biobuzz_mentor_s3`)).toBeUndefined();
  });
  it("a recommender in another team cannot touch this team (the team comes from the caller's own document)", async () => {
    signIn("otherMentor");
    expect((await recommend(["s1"], { teamId: "ZED" })).status).toBe(400); // s1 is not on the caller's team
    expect(fake.ids(REC)).toEqual([]);
  });
  it("a scout (a role that cannot recommend) gets 403 and nothing is written", async () => {
    signIn("s1");
    expect((await recommend(["s2"])).status).toBe(403);
    expect(fake.ids(REC)).toEqual([]);
  });
  it("rejects yourself, more than 3, a bad list, an ineligible role, a stranger and a bad season", async () => {
    signIn("mentor");
    expect((await recommend(["mentor"])).status).toBe(400);
    expect((await recommend(["s1", "s2", "s3", "s4"])).status).toBe(400);
    expect((await recommend("s1")).status).toBe(400);
    expect((await recommend(["coach"])).status).toBe(400); // a Team Coach is not eligible to win by default
    expect((await recommend(["other"])).status).toBe(400); // not on this team
    expect((await recommend(["ghost"])).status).toBe(400); // no such account
    expect((await recommend(["s1"], { seasonId: "x/y" })).status).toBe(400);
    expect((await send("PUT", null, "{not json")).status).toBe(400);
    expect(fake.ids(REC)).toEqual([]);
  });
  it("the team's own settings decide who may recommend and who is eligible", async () => {
    fake.seed("programs/ftc/teams/ZED/showcaseConfig/main", { version: 1, eligibleRoles: ["match-scout"], includeUids: [], excludeUids: ["s2"], weights: { trialAccuracy: 1, competitiveAccuracy: 1, eventAccuracy: 1, practiceSessions: 1, eventForms: 1 }, minSessions: 3, recommenderRoles: [], recommenderUids: ["s3"] });
    signIn("mentor");
    expect((await recommend(["s1"])).status).toBe(403); // the role list is now empty
    signIn("s3");
    expect((await recommend(["s1"])).status).toBe(200); // named as a recommender
    expect((await recommend(["s2"])).status).toBe(400); // s2 is marked never eligible
  });
  it("the other program writes under its own prefix", async () => {
    fake.seed("users/frcmentor", { displayName: "FRC Mentor", teamId: "ALPHA", isTeamAdmin: true });
    signIn("frcmentor");
    // An FRC admin has no recommender role by default (the CS user document has no Team Mentor role here): the answer is a clean 403, and nothing lands under ftc.
    expect((await send("PUT", { program: "frc", seasonId: "rebuilt", scoutUids: [] })).status).toBe(403);
    expect(fake.ids(REC)).toEqual([]);
  });
});

describe("the season winner", () => {
  it("an admin records a winner from their own team: stored, audited with the person, and visible to teammates", async () => {
    signIn("admin");
    const res = await send("POST", { program: "ftc", seasonId: "biobuzz", uid: "s1", score: 97.5 });
    expect(res.status).toBe(200);
    expect(fake.read(`${WIN}/biobuzz`)).toMatchObject({ seasonId: "biobuzz", uid: "s1", score: 97.5, recordedBy: "admin" });
    const auditIds = fake.ids("programs/ftc/auditLog");
    expect(auditIds).toHaveLength(1);
    expect(fake.read(`programs/ftc/auditLog/${auditIds[0]}`)).toMatchObject({ teamId: "ZED", uid: "admin", action: "record-showcase-winner", target: { seasonId: "biobuzz", targetUid: "s1" } });
    signIn("s3");
    expect((await (await get("?program=ftc&season=rebuilt")).json()).winners).toEqual([{ seasonId: "biobuzz", uid: "s1", score: 97.5, recordedAt: expect.any(Number) }]);
  });
  it("recording again replaces the winner of that season", async () => {
    signIn("admin");
    await send("POST", { program: "ftc", seasonId: "biobuzz", uid: "s1", score: 90 });
    await send("POST", { program: "ftc", seasonId: "biobuzz", uid: "s2", score: null });
    expect(fake.read(`${WIN}/biobuzz`)).toMatchObject({ uid: "s2", score: null });
    expect(fake.ids(WIN)).toEqual(["biobuzz"]);
  });
  it("a non-admin, a winner from another team and a bad score are refused", async () => {
    signIn("mentor");
    expect((await send("POST", { program: "ftc", seasonId: "biobuzz", uid: "s1" })).status).toBe(403);
    signIn("admin");
    expect((await send("POST", { program: "ftc", seasonId: "biobuzz", uid: "other" })).status).toBe(400);
    expect((await send("POST", { program: "ftc", seasonId: "biobuzz", uid: "ghost" })).status).toBe(400);
    expect((await send("POST", { program: "ftc", seasonId: "biobuzz", uid: "s1", score: -5 })).status).toBe(400);
    expect((await send("POST", { program: "ftc", seasonId: "biobuzz", uid: "s1", score: "high" })).status).toBe(400);
    expect((await send("POST", { program: "ftc", seasonId: "biobuzz", uid: "" })).status).toBe(400);
    expect((await send("POST", { program: "ftc", seasonId: "a/b", uid: "s1" })).status).toBe(400);
    expect(fake.ids(WIN)).toEqual([]);
  });
  it("an admin clears a recorded winner (audited); a non-admin cannot, and clearing nothing is fine", async () => {
    signIn("admin");
    await send("POST", { program: "ftc", seasonId: "biobuzz", uid: "s1" });
    signIn("mentor");
    expect((await send("DELETE", { program: "ftc", seasonId: "biobuzz" })).status).toBe(403);
    expect(fake.read(`${WIN}/biobuzz`)).toBeDefined();
    signIn("admin");
    expect((await send("DELETE", { program: "ftc", seasonId: "biobuzz" })).status).toBe(200);
    expect(fake.read(`${WIN}/biobuzz`)).toBeUndefined();
    const actions = fake.ids("programs/ftc/auditLog").map((id) => (fake.read(`programs/ftc/auditLog/${id}`) as { action: string }).action).sort();
    expect(actions).toEqual(["clear-showcase-winner", "record-showcase-winner"]);
    expect((await send("DELETE", { program: "ftc", seasonId: "biobuzz" })).status).toBe(200);
  });
  it("the platform owner is bound to their own team (no team named in the request is trusted)", async () => {
    signIn("owner");
    expect((await send("POST", { program: "ftc", seasonId: "biobuzz", uid: "s1", teamId: "ZED" })).status).toBe(403);
  });
});
