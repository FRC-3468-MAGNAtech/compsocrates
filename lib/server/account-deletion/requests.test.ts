import { describe, expect, it } from "vitest";
import { COOLDOWN_MS, DELETED_ACCOUNT_NAME, isDeletedAccountId } from "@/lib/deletion/constants";
import { programPath } from "@/lib/firebase/paths";
import { formerAccountPath, jobPath, parseJob, runDeletion } from "@/lib/server/account-deletion/job";
import { handleSelfRequest, handleTeamRequests, requestPath, type TeamHandlerEnv, type TeamRef } from "@/lib/server/account-deletion/requests";
import { relinkPath } from "@/lib/server/account-deletion/relink";
import type { Caller } from "@/lib/server/account-deletion/handlers";
import { FakeAuth, FakeStore, makeDeps } from "@/lib/server/account-deletion/test-support";

// T-025 part 1: deletion as a request a verified team admin approves, an admin's own delete of a member, and the email kept for a later relink.
const NOW = 1_700_000_000_000;
const frc = (n: string) => programPath("frc", n);
const ftc = (n: string) => programPath("ftc", n);
const ADA = "uid-ada";
const BOSS = "uid-boss";
const verifiedMembership = (uid: string, teamId: string, over: Record<string, unknown> = {}) => ({
  uid, teamId, role: "coach", roles: null, secondaryRoles: [], isAdmin: true, isOwner: false, fieldTeamIds: null, name: "Boss", status: "active", origin: "verified", joinedAt: 1, leftAt: null, endedBy: null, updatedAt: 1, ...over,
});

function setup(over: { memberships?: boolean; enabled?: boolean; bossVerified?: boolean; extra?: (s: FakeStore) => void } = {}) {
  const store = new FakeStore();
  const auth = new FakeAuth().addUser({ uid: ADA, email: "Ada@Example.org", displayName: "Ada Lovelace" }).addUser({ uid: BOSS, email: "boss@example.org" });
  const clock = { now: NOW };
  const deps = makeDeps({ store, auth, nowMs: () => clock.now, memberships: over.memberships ?? true });
  store.seed(`${frc("users")}/${ADA}`, { displayName: "Ada Lovelace", teamId: "T1", role: "match-scout" });
  store.seed(`${frc("users")}/${BOSS}`, { displayName: "Boss", teamId: "T1", isTeamAdmin: true, role: "coach" });
  store.seed(`${frc("teams")}/T1`, { ownerUid: BOSS });
  store.seed(`${frc("scouting")}/s1`, { scoutId: ADA, scoutName: "Ada Lovelace", teamId: "T1", teamNumber: 254 });
  if (over.bossVerified !== false) store.seed(`${frc("memberships")}/T1_${BOSS}`, verifiedMembership(BOSS, "T1"));
  over.extra?.(store);
  const removed: { team: TeamRef; uid: string }[] = [];
  const env = (): TeamHandlerEnv => ({
    deps,
    settings: { enabled: over.enabled ?? true, runWrites: 3000 },
    nowMs: clock.now,
    rateLimit: async () => true,
    removeFromTeam: async (team, uid) => {
      removed.push({ team, uid });
      return { status: 200, body: { ok: true } };
    },
  });
  return { store, auth, deps, clock, env, removed };
}

const ada = (over: Partial<Caller> = {}): Caller => ({ uid: ADA, name: "Ada Lovelace", authTimeSeconds: Math.floor(NOW / 1000) - 30, isPlatformOwner: false, ...over });
const boss = (over: Partial<Caller> = {}): Caller => ({ uid: BOSS, name: "Boss", authTimeSeconds: Math.floor(NOW / 1000), isPlatformOwner: false, ...over });
const T1 = { program: "frc", teamId: "T1" };

describe("the person asks: POST /api/account/delete", () => {
  it("with a verified admin on the team, it writes a request (no name, no email) and deletes nothing yet", async () => {
    const s = setup();
    expect(await handleSelfRequest(s.env(), ada(), { confirm: "DELETE" })).toEqual({ status: 200, body: { ok: true, status: "requested" } });
    expect(s.store.has(jobPath(ADA))).toBe(false);
    expect(s.auth.users.get(ADA)?.disabled).toBe(false);
    const req = s.store.read(requestPath(ADA));
    expect(req).toMatchObject({ status: "pending", teamKeys: ["frc:T1"], requestedAt: NOW });
    expect(JSON.stringify(req)).not.toMatch(/Ada|example/i);
    // Asking again is not a second request.
    expect(await handleSelfRequest(s.env(), ada(), { confirm: "DELETE" })).toMatchObject({ body: { status: "requested" } });
  });

  it("with nobody who could approve (the admin is not verified while memberships are ON), the deletion starts at once", async () => {
    const s = setup({ bossVerified: false });
    expect(await handleSelfRequest(s.env(), ada(), { confirm: "DELETE" })).toMatchObject({ status: 200, body: { status: "started" } });
    expect(parseJob(s.store.read(jobPath(ADA)))?.requestedBy).toBe("self");
    expect(s.store.has(requestPath(ADA))).toBe(false);
  });

  it("while memberships are OFF a plain team admin can approve", async () => {
    const s = setup({ memberships: false, bossVerified: false });
    expect(await handleSelfRequest(s.env(), ada(), { confirm: "DELETE" })).toMatchObject({ body: { status: "requested" } });
  });

  it("status and cancel", async () => {
    const s = setup();
    expect(await handleSelfRequest(s.env(), ada(), { action: "status" })).toEqual({ status: 200, body: { ok: true, request: null } });
    await handleSelfRequest(s.env(), ada(), { confirm: "DELETE" });
    expect(await handleSelfRequest(s.env(), ada(), { action: "status" })).toMatchObject({ body: { request: { status: "pending", requestedAt: NOW, decidedAt: null } } });
    expect(await handleSelfRequest(s.env(), ada(), { action: "cancel" })).toMatchObject({ body: { cancelled: true } });
    expect(s.store.has(requestPath(ADA))).toBe(false);
  });

  it("keeps the old refusals: the typed word, a recent sign-in, never a platform owner, kill switch OFF", async () => {
    const s = setup();
    expect(await handleSelfRequest(s.env(), ada(), { confirm: "delete" })).toMatchObject({ status: 400, body: { code: "not_confirmed" } });
    expect(await handleSelfRequest(s.env(), ada({ authTimeSeconds: Math.floor(NOW / 1000) - 3600 }), { confirm: "DELETE" })).toMatchObject({ status: 401, body: { code: "reauth_required" } });
    expect(await handleSelfRequest(s.env(), ada({ isPlatformOwner: true }), { confirm: "DELETE" })).toMatchObject({ status: 403, body: { code: "platform_owner" } });
    expect((await handleSelfRequest(setup({ enabled: false }).env(), ada(), { confirm: "DELETE" })).body.code).toBe("deletion_disabled");
    expect(s.store.has(requestPath(ADA))).toBe(false);
  });

  it("an admin who would leave a team without an admin is told at request time", async () => {
    const s = setup({
      extra: (st) => {
        st.seed(`${frc("users")}/${ADA}`, { displayName: "Ada Lovelace", teamId: "T1", isTeamAdmin: true, role: "coach" });
        st.seed(`${frc("users")}/${BOSS}`, { displayName: "Boss", teamId: "T1", role: "match-scout" });
        st.seed(`${frc("teams")}/T1`, { ownerUid: ADA });
        st.seed(`${frc("users")}/carl`, { displayName: "Carl", teamId: "T1", isTeamAdmin: true, role: "coach" });
        st.seed(`${frc("memberships")}/T1_carl`, verifiedMembership("carl", "T1", { name: "Carl", isOwner: false }));
      },
    });
    // Ada is the owner: the guard refuses while she still owns a team with other members.
    expect(await handleSelfRequest(s.env(), ada(), { confirm: "DELETE" })).toMatchObject({ status: 409, body: { code: "last_admin" } });
    expect(s.store.has(requestPath(ADA))).toBe(false);
  });
});

describe("a verified admin: POST /api/team/account-requests", () => {
  it("lists, approves (the job starts as `approved`, the request goes) and denies", async () => {
    const s = setup();
    await handleSelfRequest(s.env(), ada(), { confirm: "DELETE" });
    expect(await handleTeamRequests(s.env(), boss(), { ...T1, action: "list" })).toEqual({ status: 200, body: { ok: true, requests: [{ uid: ADA, requestedAt: NOW }], relinks: [] } });

    const denied = setup();
    await handleSelfRequest(denied.env(), ada(), { confirm: "DELETE" });
    expect(await handleTeamRequests(denied.env(), boss(), { ...T1, action: "deny", uid: ADA })).toMatchObject({ body: { status: "denied" } });
    expect(await handleSelfRequest(denied.env(), ada(), { action: "status" })).toEqual({ status: 200, body: { ok: true, request: { status: "denied", requestedAt: NOW, decidedAt: NOW } } });
    // Who denied it is stored for the record, never sent to the person.
    expect(denied.store.read(requestPath(ADA))).toMatchObject({ status: "denied", decidedBy: BOSS });
    expect(await handleTeamRequests(denied.env(), boss(), { ...T1, action: "list" })).toMatchObject({ body: { requests: [] } });

    expect(await handleTeamRequests(s.env(), boss(), { ...T1, action: "approve", uid: ADA })).toMatchObject({ status: 200, body: { status: "started" } });
    expect(parseJob(s.store.read(jobPath(ADA)))?.requestedBy).toBe("approved");
    expect(s.auth.users.get(ADA)?.disabled).toBe(true);
    expect(s.store.has(requestPath(ADA))).toBe(false);
    expect(s.deps.audits[0]).toMatchObject({ action: "start-account-deletion", actor: { uid: BOSS } });
    expect(await handleTeamRequests(s.env(), boss(), { ...T1, action: "approve", uid: ADA })).toMatchObject({ status: 404, body: { code: "no_such_request" } });
  });

  it("refuses a caller who is not a verified admin of the team, and a request of another team", async () => {
    const s = setup({ bossVerified: false, extra: (st) => st.seed(`${frc("memberships")}/T9_${BOSS}`, verifiedMembership(BOSS, "T9")) });
    expect(await handleTeamRequests(s.env(), boss(), { ...T1, action: "list" })).toMatchObject({ status: 403, body: { code: "not_verified_admin" } });
    expect(await handleTeamRequests(s.env(), ada(), { ...T1, action: "list" })).toMatchObject({ status: 403 });
    const t = setup();
    await handleSelfRequest(t.env(), ada(), { confirm: "DELETE" });
    t.store.seed(`${frc("memberships")}/T2_${BOSS}`, verifiedMembership(BOSS, "T2"));
    t.store.seed(`${frc("teams")}/T2`, { ownerUid: BOSS });
    expect(await handleTeamRequests(t.env(), boss(), { program: "frc", teamId: "T2", action: "approve", uid: ADA })).toMatchObject({ status: 404 });
  });

  it("delete-member: the typed word; never an admin or the owner; a member of another team is only removed from this one", async () => {
    const s = setup({ extra: (st) => st.seed(`${frc("users")}/carl`, { displayName: "Carl", teamId: "T1", isTeamAdmin: true }) });
    expect(await handleTeamRequests(s.env(), boss(), { ...T1, action: "delete-member", uid: ADA, confirm: "nope" })).toMatchObject({ status: 400, body: { code: "not_confirmed" } });
    expect(await handleTeamRequests(s.env(), boss(), { ...T1, action: "delete-member", uid: "carl", confirm: "DELETE" })).toMatchObject({ status: 403, body: { code: "target_admin" } });
    expect(await handleTeamRequests(s.env(), boss(), { ...T1, action: "delete-member", uid: "nobody", confirm: "DELETE" })).toMatchObject({ status: 404, body: { code: "not_a_member" } });

    s.store.seed(`${ftc("users")}/${ADA}`, { name: "Ada Lovelace", teamId: "F1", primaryRole: "scout" });
    expect(await handleTeamRequests(s.env(), boss(), { ...T1, action: "delete-member", uid: ADA, confirm: "DELETE" })).toMatchObject({ status: 200, body: { status: "removed" } });
    expect(s.removed).toEqual([{ team: T1, uid: ADA }]);
    expect(s.store.has(jobPath(ADA))).toBe(false);
  });

  it("delete-member on a member of this team only starts the deletion as `admin`", async () => {
    const s = setup();
    expect(await handleTeamRequests(s.env(), boss(), { ...T1, action: "delete-member", uid: ADA, confirm: "DELETE" })).toMatchObject({ status: 200, body: { status: "started" } });
    expect(parseJob(s.store.read(jobPath(ADA)))?.requestedBy).toBe("admin");
    expect(s.removed).toEqual([]);
  });
});

describe("what the finished job keeps", () => {
  it("scouting stays as Former member, and the lower-case email is kept under the opaque id for a relink", async () => {
    const s = setup();
    await handleTeamRequests(s.env(), boss(), { ...T1, action: "delete-member", uid: ADA, confirm: "DELETE" });
    const opaque = parseJob(s.store.read(jobPath(ADA)))!.opaqueId;
    let last = await runDeletion(s.deps, ADA, { writes: 10_000, reads: 10_000 });
    for (let i = 0; i < 50 && last.body.done !== true; i++) {
      if (last.body.stoppedBy === "cooldown") s.clock.now += COOLDOWN_MS + 1;
      last = await runDeletion(s.deps, ADA, { writes: 10_000, reads: 10_000 });
    }
    expect(last.body.done).toBe(true);
    expect(s.auth.users.has(ADA)).toBe(false);
    expect(s.store.read(`${frc("scouting")}/s1`)).toMatchObject({ scoutId: opaque, scoutName: DELETED_ACCOUNT_NAME, teamNumber: 254 });
    expect(DELETED_ACCOUNT_NAME).toBe("Former member");
    expect(isDeletedAccountId(opaque)).toBe(true);
    expect(s.store.read(formerAccountPath(opaque))).toEqual({ email: "ada@example.org", emailVerified: true, programs: ["frc", "ftc"], teamIds: expect.objectContaining({ frc: ["T1"] }), deletedAt: expect.any(Number) });
    expect(s.store.has(jobPath(ADA))).toBe(false);
  });
});

describe("T-022: a new account with the same verified email gets the data back after an admin approves", () => {
  async function deleted() {
    const s = setup();
    await handleTeamRequests(s.env(), boss(), { ...T1, action: "delete-member", uid: ADA, confirm: "DELETE" });
    const opaque = parseJob(s.store.read(jobPath(ADA)))!.opaqueId;
    let last = await runDeletion(s.deps, ADA, { writes: 10_000, reads: 10_000 });
    for (let i = 0; i < 50 && last.body.done !== true; i++) {
      if (last.body.stoppedBy === "cooldown") s.clock.now += COOLDOWN_MS + 1;
      last = await runDeletion(s.deps, ADA, { writes: 10_000, reads: 10_000 });
    }
    expect(last.body.done).toBe(true);
    return { ...s, opaque };
  }
  it("a deleted person who decided someone else's request leaves the opaque id in `decidedBy`; that request stays", async () => {
    const s = setup();
    s.store.seed(requestPath("uid-other"), { teams: [{ program: "frc", teamId: "T1" }], teamKeys: ["frc:T1"], status: "denied", requestedAt: NOW, decidedAt: NOW, decidedBy: ADA });
    s.store.seed(relinkPath("uid-other-new"), { opaqueId: "deleted-0123456789abcdef0123456789abcdef", teamKeys: ["frc:T1"], name: "X", email: "x@example.org", status: "denied", requestedAt: NOW, decidedAt: NOW, decidedBy: ADA });
    await handleTeamRequests(s.env(), boss(), { ...T1, action: "delete-member", uid: ADA, confirm: "DELETE" });
    const opaque = parseJob(s.store.read(jobPath(ADA)))!.opaqueId;
    let last = await runDeletion(s.deps, ADA, { writes: 10_000, reads: 10_000 });
    for (let i = 0; i < 50 && last.body.done !== true; i++) {
      if (last.body.stoppedBy === "cooldown") s.clock.now += COOLDOWN_MS + 1;
      last = await runDeletion(s.deps, ADA, { writes: 10_000, reads: 10_000 });
    }
    expect(last.body.done).toBe(true);
    expect(s.store.read(requestPath("uid-other"))).toMatchObject({ status: "denied", decidedBy: opaque });
    expect(s.store.read(relinkPath("uid-other-new"))).toMatchObject({ status: "denied", decidedBy: opaque });
  });

  const NEW = "uid-ada-new";
  const newAda = (over: Partial<Caller> = {}): Caller => ({ uid: NEW, name: "Ada L.", authTimeSeconds: Math.floor(NOW / 1000), isPlatformOwner: false, email: "ADA@example.org", emailVerified: true, ...over });

  it("finds the former account only for a verified email, and says yes or no only", async () => {
    const s = await deleted();
    const yes = await handleSelfRequest(s.env(), newAda(), { action: "relink-status" });
    expect(yes).toEqual({ status: 200, body: { ok: true, found: true, relink: null } });
    expect(JSON.stringify(yes)).not.toContain(s.opaque);
    expect(await handleSelfRequest(s.env(), newAda({ emailVerified: false }), { action: "relink-status" })).toMatchObject({ body: { found: false } });
    expect(await handleSelfRequest(s.env(), newAda({ email: "someone@example.org" }), { action: "relink-status" })).toMatchObject({ body: { found: false } });
    expect(await handleSelfRequest(s.env(), newAda({ emailVerified: false }), { action: "relink-request" })).toMatchObject({ status: 404, body: { code: "no_former_account" } });
  });

  it("request, list (name and email shown), approve: the rows, names and membership move to the new account; the kept email goes", async () => {
    const s = await deleted();
    expect(await handleSelfRequest(s.env(), newAda(), { action: "relink-request" })).toMatchObject({ body: { status: "requested" } });
    expect(s.store.read(relinkPath(NEW))).toMatchObject({ opaqueId: s.opaque, teamKeys: ["frc:T1"], status: "pending", name: "Ada L." });
    expect(await handleTeamRequests(s.env(), boss(), { ...T1, action: "list" })).toMatchObject({ body: { relinks: [{ uid: NEW, name: "Ada L.", email: "ada@example.org", status: "pending" }] } });

    expect(await handleTeamRequests(s.env(), boss(), { ...T1, action: "approve-relink", uid: NEW })).toMatchObject({ status: 200, body: { status: "relinked" } });
    expect(s.store.read(`${frc("scouting")}/s1`)).toMatchObject({ scoutId: NEW, scoutName: "Ada L.", teamNumber: 254 });
    expect(s.store.has(formerAccountPath(s.opaque))).toBe(false);
    expect(s.store.has(relinkPath(NEW))).toBe(false);
    expect(s.store.has(`${frc("memberships")}/T1_${s.opaque}`)).toBe(false);
    expect(s.store.read(`${frc("memberships")}/T1_${NEW}`)).toMatchObject({ uid: NEW, name: "Ada L.", status: "past" });
    expect(s.store.dump()).not.toContain(s.opaque);
    expect(s.deps.audits.map((a) => a.action)).toEqual(expect.arrayContaining(["start-relink", "finish-relink"]));
    // The new account is not added to the team.
    expect(s.store.read(`${frc("users")}/${NEW}`)).toBeUndefined();
  });

  it("deny, then the person dismisses it; another team's admin cannot approve", async () => {
    const s = await deleted();
    await handleSelfRequest(s.env(), newAda(), { action: "relink-request" });
    s.store.seed(`${frc("memberships")}/T2_${BOSS}`, verifiedMembership(BOSS, "T2"));
    s.store.seed(`${frc("teams")}/T2`, { ownerUid: BOSS });
    expect(await handleTeamRequests(s.env(), boss(), { program: "frc", teamId: "T2", action: "approve-relink", uid: NEW })).toMatchObject({ status: 404 });
    expect(await handleTeamRequests(s.env(), boss(), { ...T1, action: "deny-relink", uid: NEW })).toMatchObject({ body: { status: "denied" } });
    expect(s.store.read(relinkPath(NEW))).toMatchObject({ status: "denied", decidedBy: BOSS });
    expect(await handleSelfRequest(s.env(), newAda(), { action: "relink-status" })).toMatchObject({ body: { relink: { status: "denied" } } });
    expect(await handleSelfRequest(s.env(), newAda(), { action: "relink-cancel" })).toMatchObject({ body: { cancelled: true } });
    expect(s.store.has(relinkPath(NEW))).toBe(false);
    expect(s.store.has(formerAccountPath(s.opaque))).toBe(true);
  });
});
