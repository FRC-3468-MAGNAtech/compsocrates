import { PROGRAM_IDS, type ProgramId } from "@/config/programs/types";
import { DELETE_CONFIRMATION_WORD } from "@/lib/deletion/constants";
import { programPath } from "@/lib/firebase/paths";
import { rosterRowFromUser, teamOwnerUid, type RosterRow } from "@/lib/memberships/flows";
import { membershipKey, pointerOf, readMembership } from "@/lib/memberships/model";
import { isRecentSignIn } from "@/lib/team-owner";
import { DISABLED, budgetOf, type Caller, type HandlerEnv } from "./handlers";
import { checkGuards, fail, jobPath, startDeletion, teamsOfPerson, type Result } from "./job";
import type { Data, Deps } from "./ports";
import { findFormerAccount, formerTeamKeys, parseRelink, RELINKS, relinkPath, runRelink } from "./relink";

/**
 * T-025 part 1: account deletion becomes a REQUEST that a team admin approves (the leads' decision, 2026-12-08), and a team admin can delete a member.
 *
 *   accountDeletionRequests/{uid}   (root, server only)  { teams: [{ program, teamId }], teamKeys: ["<program>:<teamId>"], status: "pending" | "denied", requestedAt, decidedAt, decidedBy }
 *
 * No name and no email is stored on a request: the admin's screen names the person from its own roster. Approving starts the existing deletion job (the 70 minute
 * cooldown, rewrite, delete, sweep) with `requestedBy: "approved"`; an admin's own delete uses `requestedBy: "admin"`.
 *
 * Who approves: a VERIFIED admin of any team the person is on, in either program. "Verified" is the Verify admins list (an active membership of origin `verified`)
 * while the memberships switch is ON, and plain team admin while it is OFF (plan default (4)). A person no admin could approve (no team, or the only admin left on
 * their teams) is deleted at once, as before, so nobody is stuck. Admins cannot delete admins or the owner; a member who is on another team too is only removed
 * from this team (the existing remove-member flow), never deleted.
 */
export const REQUESTS = "accountDeletionRequests";
export const requestPath = (uid: string) => `${REQUESTS}/${uid}`;

export type TeamRef = { program: ProgramId; teamId: string };
export const teamKey = (t: TeamRef) => `${t.program}:${t.teamId}`;

export type RequestStatus = "pending" | "denied";
/** `decidedBy`: the admin who denied it (an approved request is deleted; the approver is in the audit entry). Registry row `accountDeletionRequestsDecider`. */
export type RequestDoc = { teams: TeamRef[]; teamKeys: string[]; status: RequestStatus; requestedAt: number; decidedAt: number | null; decidedBy: string | null };

const ok = (body: Record<string, unknown> = {}): Result => ({ status: 200, body: { ok: true, ...body } });
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const isProgram = (v: unknown): v is ProgramId => (PROGRAM_IDS as readonly unknown[]).includes(v);
const cleanId = (v: unknown) => {
  const s = str(v);
  return s === "" || s.includes("/") || s.length > 200 ? "" : s;
};
const TOO_MANY: Result = fail(429, "rate_limited", "Too many attempts. Try again in a while.");

export function parseRequest(data: Data | undefined): RequestDoc | null {
  if (!data) return null;
  const teams: TeamRef[] = [];
  if (Array.isArray(data.teams)) {
    for (const t of data.teams) {
      const rec = (t ?? {}) as Data;
      if (isProgram(rec.program) && typeof rec.teamId === "string" && rec.teamId !== "") teams.push({ program: rec.program, teamId: rec.teamId });
    }
  }
  return {
    teams,
    teamKeys: teams.map(teamKey),
    status: data.status === "denied" ? "denied" : "pending",
    requestedAt: typeof data.requestedAt === "number" ? data.requestedAt : 0,
    decidedAt: typeof data.decidedAt === "number" ? data.decidedAt : null,
    decidedBy: typeof data.decidedBy === "string" && data.decidedBy !== "" ? data.decidedBy : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// who is on which team, and who may approve
// ---------------------------------------------------------------------------------------------------------------------------------------------

/** Every team the person is an ACTIVE member of, in every program (the pointer plus active memberships). */
export async function activeTeams(deps: Deps, uid: string): Promise<TeamRef[]> {
  const out: TeamRef[] = [];
  for (const program of PROGRAM_IDS) {
    const p = await teamsOfPerson(deps, program, uid);
    for (const teamId of [...p.active].sort()) out.push({ program, teamId });
  }
  return out;
}

/** The person's row on one team (admin and owner from the document that is the truth for it), or null when they are not an active member of it. */
export async function memberRow(deps: Deps, t: TeamRef, uid: string): Promise<{ row: RosterRow; ownerUid: string; origin: "pointer" | "verified" | null } | null> {
  const user = await deps.store.get(`${programPath(t.program, "users")}/${uid}`);
  const key = membershipKey(t.teamId, uid);
  const memDoc = key.ok ? await deps.store.get(`${programPath(t.program, "memberships")}/${key.id}`) : null;
  const mem = readMembership(memDoc?.data);
  const memActive = !!mem && mem.status === "active" && mem.teamId === t.teamId && mem.uid === uid;
  const onPointer = pointerOf(user?.data) === t.teamId;
  if (!onPointer && !memActive) return null;
  const row: RosterRow = onPointer && user ? rosterRowFromUser(t.program, uid, user.data) : { uid, name: mem?.name ?? "", isAdmin: mem?.isAdmin === true, isOwner: mem?.isOwner === true, pointer: false };
  const team = await deps.store.get(`${programPath(t.program, "teams")}/${t.teamId}`);
  return { row, ownerUid: team ? teamOwnerUid(t.program, team.data) : "", origin: memActive && mem ? mem.origin : null };
}

const isAdminRow = (m: { row: RosterRow; ownerUid: string }) => m.row.isAdmin || m.row.isOwner || (m.ownerUid !== "" && m.ownerUid === m.row.uid);

/** A verified admin of the team: an admin (or the owner); while memberships are ON, also on the Verify admins list (an active membership of origin `verified`). */
export async function isVerifiedAdmin(deps: Deps, t: TeamRef, uid: string, membershipsOn: boolean): Promise<boolean> {
  const m = await memberRow(deps, t, uid);
  if (!m || !isAdminRow(m)) return false;
  return membershipsOn ? m.origin === "verified" : true;
}

/** Is there anyone other than `uid` who could approve: a verified admin of one of these teams? Reads each team's roster (pointer users, and memberships while ON). */
export async function hasApprover(deps: Deps, uid: string, teams: readonly TeamRef[], membershipsOn: boolean): Promise<boolean> {
  for (const t of teams) {
    const users = await deps.store.query({ path: programPath(t.program, "users"), where: [{ field: "teamId", op: "==", value: t.teamId }], limit: 1000 });
    const team = await deps.store.get(`${programPath(t.program, "teams")}/${t.teamId}`);
    const ownerUid = team ? teamOwnerUid(t.program, team.data) : "";
    const pointerAdmins = new Set(users.filter((u) => u.id !== uid).map((u) => rosterRowFromUser(t.program, u.id, u.data)).filter((r) => isAdminRow({ row: r, ownerUid })).map((r) => r.uid));
    if (!membershipsOn) {
      if (pointerAdmins.size > 0) return true;
      continue;
    }
    const pointerUids = new Set(users.map((u) => u.id));
    const mems = await deps.store.query({ path: programPath(t.program, "memberships"), where: [{ field: "teamId", op: "==", value: t.teamId }, { field: "status", op: "==", value: "active" }], limit: 1000 });
    for (const d of mems) {
      const rec = readMembership(d.data);
      if (!rec || rec.uid === uid || rec.origin !== "verified") continue;
      // The user document is the truth for the active team; the membership for any other.
      const admin = pointerUids.has(rec.uid) ? pointerAdmins.has(rec.uid) : rec.isAdmin || rec.isOwner || ownerUid === rec.uid;
      if (admin) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// the person: POST /api/account/delete  { action?: "request" | "status" | "cancel", confirm? }
// ---------------------------------------------------------------------------------------------------------------------------------------------

/**
 * `request` (the default, so an older page that sends only `{ confirm }` still works): the typed word and a recent sign-in, as before. Answers `requested` (an admin
 * must approve) or `started` (nobody could approve, so the deletion started at once). `status` answers the person's own request (pending or denied) or null.
 * `cancel` withdraws a pending request or dismisses a denied one.
 */
export async function handleSelfRequest(env: HandlerEnv, caller: Caller | null, body: Data): Promise<Result> {
  if (!env.settings.enabled) return DISABLED;
  if (!caller) return fail(401, "not_signed_in", "Not signed in.");
  const action = str(body.action) || "request";
  const { deps } = env;
  if (action === "status") {
    const req = parseRequest((await deps.store.get(requestPath(caller.uid)))?.data);
    return ok({ request: req ? { status: req.status, requestedAt: req.requestedAt, decidedAt: req.decidedAt } : null });
  }
  if (action === "cancel") {
    if (!(await env.rateLimit(`account-delete_${caller.uid}`, 10))) return TOO_MANY;
    const existing = await deps.store.get(requestPath(caller.uid));
    if (existing) await deps.store.commit([{ kind: "delete", path: requestPath(caller.uid) }]);
    return ok({ cancelled: existing !== null });
  }
  if (action === "relink-status" || action === "relink-request" || action === "relink-cancel") return handleRelinkSelf(env, caller, action);
  if (action !== "request") return fail(400, "bad_request", "Unknown action.");

  const named = str(body.uid);
  if (named !== "" && named !== caller.uid) return fail(403, "not_self", "You can only delete your own account.");
  if (caller.isPlatformOwner) return fail(403, "platform_owner", "A platform owner's account cannot be deleted here.");
  if (str(body.confirm) !== DELETE_CONFIRMATION_WORD) return fail(400, "not_confirmed", `Type ${DELETE_CONFIRMATION_WORD} to confirm.`);
  if (!isRecentSignIn(caller.authTimeSeconds, env.nowMs)) return fail(401, "reauth_required", "Confirm it's you: sign in again, then retry.");
  if (!(await env.rateLimit(`account-delete_${caller.uid}`, 10))) return TOO_MANY;
  if (await deps.store.get(jobPath(caller.uid))) return fail(409, "deletion_in_progress", "This account is already being deleted.");

  const pending = parseRequest((await deps.store.get(requestPath(caller.uid)))?.data);
  if (pending?.status === "pending") return ok({ status: "requested" });

  const teams = await activeTeams(deps, caller.uid);
  if (!(await hasApprover(deps, caller.uid, teams, await deps.membershipsEnabled()))) {
    const r = await startDeletion(deps, { uid: caller.uid, requestedBy: "self", actor: { uid: "system", name: "Account deletion" }, budget: budgetOf(env.settings) });
    return r.status === 200 ? ok({ status: "started" }) : r;
  }
  // The refusals an approval would hit later (the only admin of a team with other members) are told now, while the person can still act on them.
  const guarded = await checkGuards(deps, caller.uid);
  if (guarded.refusal) return guarded.refusal;
  await deps.store.commit([{ kind: "set", path: requestPath(caller.uid), data: { teams, teamKeys: teams.map(teamKey), status: "pending", requestedAt: env.nowMs, decidedAt: null, decidedBy: null } }]);
  return ok({ status: "requested" });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// T-022: the person asks for a former account's data (same route, `relink-*` actions)
// ---------------------------------------------------------------------------------------------------------------------------------------------

/**
 * `relink-status`: whether a former account with this VERIFIED email was found (yes or no only: never its id, teams or date) and the person's own relink request.
 * `relink-request`: asks the former account's team admins to restore it. `relink-cancel`: withdraws a waiting request or dismisses a declined one.
 */
async function handleRelinkSelf(env: HandlerEnv, caller: Caller, action: string): Promise<Result> {
  const { deps } = env;
  const mine = parseRelink((await deps.store.get(relinkPath(caller.uid)))?.data);
  if (action === "relink-status") {
    if (mine) return ok({ found: true, relink: { status: mine.status, requestedAt: mine.requestedAt, decidedAt: mine.decidedAt } });
    const former = await findFormerAccount(deps, caller.email, caller.emailVerified === true);
    return ok({ found: former !== null, relink: null });
  }
  if (!(await env.rateLimit(`account-delete_${caller.uid}`, 10))) return TOO_MANY;
  if (action === "relink-cancel") {
    if (mine && (mine.status === "pending" || mine.status === "denied")) await deps.store.commit([{ kind: "delete", path: relinkPath(caller.uid) }]);
    return ok({ cancelled: mine !== null && mine.status !== "running" && mine.status !== "stalled" });
  }
  if (mine && mine.status !== "denied") return ok({ status: mine.status === "pending" ? "requested" : mine.status });
  const former = await findFormerAccount(deps, caller.email, caller.emailVerified === true);
  if (!former) return fail(404, "no_former_account", "No former account with this verified email was found.");
  const name = caller.name.trim().slice(0, 80) || "Member";
  await deps.store.commit([{ kind: "set", path: relinkPath(caller.uid), data: { opaqueId: former.opaqueId, teamKeys: formerTeamKeys(former), name, email: former.email, status: "pending", requestedAt: env.nowMs, decidedAt: null, decidedBy: null } }]);
  return ok({ status: "requested" });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// a team admin: POST /api/team/account-requests  { program, teamId, action: "list" | "approve" | "deny" | "delete-member", uid?, confirm? }
// ---------------------------------------------------------------------------------------------------------------------------------------------

export type TeamHandlerEnv = HandlerEnv & {
  /** The existing remove-member flow (a member who is on another team too is only removed from this one). */
  removeFromTeam: (t: TeamRef, uid: string) => Promise<Result>;
};

export type RequestRow = { uid: string; requestedAt: number };
/** A relink waiting for this team: the new account is not on the roster, so its name and the matched email are sent (both are the requester's own). */
export type RelinkRow = { uid: string; name: string; email: string; requestedAt: number; status: "pending" | "running" | "stalled" };

export async function handleTeamRequests(env: TeamHandlerEnv, caller: Caller | null, body: Data): Promise<Result> {
  if (!env.settings.enabled) return DISABLED;
  if (!caller) return fail(401, "not_signed_in", "Not signed in.");
  if (!isProgram(body.program)) return fail(400, "program_required", "Missing program.");
  const teamId = cleanId(body.teamId);
  if (teamId === "") return fail(400, "invalid_team", "That team id is not valid.");
  const team: TeamRef = { program: body.program, teamId };
  const key = teamKey(team);
  if (!(await env.rateLimit(`account-requests_${caller.uid}`, 120))) return TOO_MANY;
  const { deps } = env;
  if (!(await isVerifiedAdmin(deps, team, caller.uid, await deps.membershipsEnabled()))) return fail(403, "not_verified_admin", "Only a verified admin of this team can do this.");
  const actor = { uid: caller.uid, name: caller.name };
  const action = str(body.action);

  if (action === "list") {
    const docs = await deps.store.query({ path: REQUESTS, where: [{ field: "teamKeys", op: "array-contains", value: key }], limit: 100 });
    const requests: RequestRow[] = [];
    for (const d of docs) {
      const req = parseRequest(d.data);
      if (req?.status === "pending" && d.id !== caller.uid) requests.push({ uid: d.id, requestedAt: req.requestedAt });
    }
    const relinkDocs = await deps.store.query({ path: RELINKS, where: [{ field: "teamKeys", op: "array-contains", value: key }], limit: 100 });
    const relinks: RelinkRow[] = [];
    for (const d of relinkDocs) {
      const r = parseRelink(d.data);
      if (r && r.status !== "denied" && d.id !== caller.uid) relinks.push({ uid: d.id, name: r.name, email: r.email, requestedAt: r.requestedAt, status: r.status });
    }
    return ok({ requests: requests.sort((a, b) => a.requestedAt - b.requestedAt), relinks: relinks.sort((a, b) => a.requestedAt - b.requestedAt) });
  }

  const uid = cleanId(body.uid);
  if (uid === "") return fail(400, "bad_request", "Missing member.");
  if (uid === caller.uid) return fail(400, "not_self", "Use Account settings to delete your own account.");

  if (action === "approve" || action === "deny") {
    const req = parseRequest((await deps.store.get(requestPath(uid)))?.data);
    if (!req || req.status !== "pending" || !req.teamKeys.includes(key)) return fail(404, "no_such_request", "That request is no longer waiting.");
    if (action === "deny") {
      await deps.store.commit([{ kind: "update", path: requestPath(uid), data: { status: "denied", decidedAt: env.nowMs, decidedBy: caller.uid } }]);
      return ok({ status: "denied" });
    }
    const r = await startDeletion(deps, { uid, requestedBy: "approved", actor, budget: budgetOf(env.settings) });
    if (r.status !== 200) return r;
    await deps.store.commit([{ kind: "delete", path: requestPath(uid) }]);
    return ok({ status: "started" });
  }

  if (action === "approve-relink" || action === "deny-relink") {
    const r = parseRelink((await deps.store.get(relinkPath(uid)))?.data);
    if (!r || r.status === "denied" || !r.teamKeys.includes(key)) return fail(404, "no_such_request", "That request is no longer waiting.");
    if (action === "deny-relink") {
      if (r.status !== "pending") return fail(409, "relink_running", "That restore has already started.");
      await deps.store.commit([{ kind: "update", path: relinkPath(uid), data: { status: "denied", decidedAt: env.nowMs, decidedBy: caller.uid } }]);
      return ok({ status: "denied" });
    }
    if (r.status === "pending") {
      await deps.store.commit([{ kind: "update", path: relinkPath(uid), data: { status: "running", step: "rewrite", passDone: [], sweepLoops: 0, runs: 0, lastError: null, decidedAt: env.nowMs, decidedBy: caller.uid } }]);
      await deps.audit("start-relink", actor, { teamKey: key });
    }
    const run = await runRelink(deps, uid, budgetOf(env.settings), { resume: r.status === "stalled" });
    if (run.status !== 200) return run;
    return ok({ status: run.body.done === true ? "relinked" : "running" });
  }

  if (action === "delete-member") {
    if (str(body.confirm) !== DELETE_CONFIRMATION_WORD) return fail(400, "not_confirmed", `Type ${DELETE_CONFIRMATION_WORD} to confirm.`);
    const target = await memberRow(deps, team, uid);
    if (!target) return fail(404, "not_a_member", "That person is not a member of this team.");
    if (isAdminRow(target)) return fail(403, "target_admin", "Admins can't delete another admin or the owner.");
    const elsewhere = (await activeTeams(deps, uid)).filter((t) => teamKey(t) !== key);
    if (elsewhere.length > 0) {
      const r = await env.removeFromTeam(team, uid);
      return r.status === 200 ? ok({ status: "removed" }) : r;
    }
    const r = await startDeletion(deps, { uid, requestedBy: "admin", actor, budget: budgetOf(env.settings) });
    return r.status === 200 ? ok({ status: "started" }) : r;
  }

  return fail(400, "bad_request", "Unknown action.");
}
