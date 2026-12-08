import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { PROGRAMS } from "@/config/programs";
import type { ProgramId } from "@/config/programs/types";
import { EMPTY_SHOWCASE_SETTINGS, isEligible, isRecommender, isSeasonId, parseShowcaseSettings, validateRecommendationInput, type ShowcaseSettings, type ShowcaseWinner } from "@/lib/achievements/showcase";
import { callerMembership, programOf, type AchievementCaller, type RouteResult } from "@/lib/server/achievement-config";
import { teamAuditDoc } from "@/lib/server/audit";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { showcaseConfigPath } from "@/lib/server/showcase-config";
import { readCoachPowers } from "@/lib/server/coach-powers";
import { withCoachPowers, type RoleId } from "@/lib/roles";

/**
 * T-046: the Best Scout mentor recommendations and the season-winner record. Both live under the team, written and read ONLY here (Admin SDK; the Firestore rules deny
 * clients with the catch-all, so NOTHING is added to the rules):
 *   `teams/{teamId}/showcaseRecommendations/{seasonId}_{recommenderUid}_{scoutUid}`  one document per recommendation (`seasonId`, `recommenderUid`, `scoutUid`, `updatedAt`),
 *   `teams/{teamId}/showcaseWinners/{seasonId}`                                       the recorded winner (`seasonId`, `uid`, `score`, `recordedAt`, `recordedBy`).
 * The team always comes from the caller's own user document, never from the request.
 *  - READ: a signed-in teammate gets the SET of scouts recommended this season (no recommender is named: it is needed to work out ranks in the browser), their OWN
 *    recommendations, whether they may recommend, and the recorded winners.
 *  - RECOMMEND: a member whose primary role is on the team's recommender list (or who is named there) replaces their own recommendations for the season: up to 3 scouts, each
 *    on the same team and eligible to win, never themselves. Not audited (an audit entry would publish the recommendation to every admin).
 *  - WINNER: a team admin records or clears a season's winner (a member of the same team); audited.
 */

const HOUR_MS = 60 * 60 * 1000;
const WRITES_PER_HOUR = 60;
const READS_PER_HOUR = 600;

const fail = (status: number, code: string, error: string, extra: Record<string, unknown> = {}): RouteResult => ({ status, body: { ok: false, code, error, ...extra } });

const prefixOf = (program: ProgramId) => PROGRAMS[program].firestorePrefix;
export const recommendationsPath = (program: ProgramId, teamId: string) => `${prefixOf(program)}teams/${teamId}/showcaseRecommendations`;
export const winnersPath = (program: ProgramId, teamId: string) => `${prefixOf(program)}teams/${teamId}/showcaseWinners`;
const auditPath = (program: ProgramId) => `${prefixOf(program)}auditLog`;

async function settingsOf(db: Firestore, program: ProgramId, teamId: string): Promise<ShowcaseSettings> {
  const snap = await db.doc(showcaseConfigPath(program, teamId)).get();
  return snap.exists ? parseShowcaseSettings(snap.data()) : EMPTY_SHOWCASE_SETTINGS;
}

function winnerOf(id: string, data: Record<string, unknown> | undefined): ShowcaseWinner | null {
  if (!data || typeof data.uid !== "string" || !data.uid) return null;
  return { seasonId: typeof data.seasonId === "string" ? data.seasonId : id, uid: data.uid, score: typeof data.score === "number" && Number.isFinite(data.score) ? data.score : null, recordedAt: typeof data.recordedAt === "number" ? data.recordedAt : null };
}

/** T-221: the caller's primary role as their powers see it (a Team Mentor without Team Coach powers is a Match Scout). */
async function effectiveRole(db: Firestore, program: ProgramId, teamId: string, uid: string, role: RoleId): Promise<RoleId> {
  return withCoachPowers({ primaryRole: role }, await readCoachPowers(db, program, teamId, uid)).primaryRole ?? role;
}

export async function readShowcaseRecords(db: Firestore, caller: AchievementCaller, programInput: unknown, seasonInput: unknown): Promise<RouteResult> {
  const p = programOf(programInput);
  if (!p.ok) return p.result;
  if (!isSeasonId(seasonInput)) return fail(400, "invalid_season", "Say which game this is for.");
  const limit = await consumeRateLimit(db, `showcase-records-read_${caller.uid}`, READS_PER_HOUR, HOUR_MS);
  if (!limit.allowed) return fail(429, "rate_limited", "Too many requests. Try again later.");
  const member = await callerMembership(db, p.program, caller.uid);
  if (!member.teamId) return { status: 200, body: { ok: true, teamId: null, seasonId: seasonInput, recommended: [], mine: [], canRecommend: false, winners: [] } };

  const settings = await settingsOf(db, p.program, member.teamId);
  const recs = await db.collection(recommendationsPath(p.program, member.teamId)).where("seasonId", "==", seasonInput).get();
  const recommended = new Set<string>();
  const mine = new Set<string>();
  for (const doc of recs.docs) {
    const d = doc.data() as Record<string, unknown>;
    if (typeof d.scoutUid !== "string" || !d.scoutUid) continue;
    recommended.add(d.scoutUid);
    if (d.recommenderUid === caller.uid) mine.add(d.scoutUid);
  }
  const winnerDocs = await db.collection(winnersPath(p.program, member.teamId)).get();
  const winners = winnerDocs.docs.map((d) => winnerOf(d.id, d.data() as Record<string, unknown>)).filter((w): w is ShowcaseWinner => w !== null);
  return {
    status: 200,
    body: {
      ok: true,
      teamId: member.teamId,
      seasonId: seasonInput,
      recommended: [...recommended],
      mine: [...mine],
      canRecommend: isRecommender({ uid: caller.uid, primaryRole: await effectiveRole(db, p.program, member.teamId, caller.uid, member.primaryRole) }, settings),
      winners,
    },
  };
}

export type RecommendInput = { program?: unknown; seasonId?: unknown; scoutUids?: unknown };

export async function saveRecommendations(db: Firestore, caller: AchievementCaller, input: RecommendInput, now: () => number = Date.now): Promise<RouteResult> {
  const p = programOf(input.program);
  if (!p.ok) return p.result;
  const { program } = p;
  if (!isSeasonId(input.seasonId)) return fail(400, "invalid_season", "Say which game this is for.");
  const seasonId = input.seasonId;

  const member = await callerMembership(db, program, caller.uid);
  if (!member.teamId) return fail(403, "forbidden", "Only a recommender on a team can recommend a scout.");
  const settings = await settingsOf(db, program, member.teamId);
  if (!isRecommender({ uid: caller.uid, primaryRole: await effectiveRole(db, program, member.teamId, caller.uid, member.primaryRole) }, settings)) return fail(403, "forbidden", "Your role cannot recommend a scout. A team admin can change who can.");

  const valid = validateRecommendationInput(caller.uid, input.scoutUids);
  if (!valid.ok) return fail(400, valid.code, valid.error);
  // Every scout is checked against the server's own record of the team and the eligibility settings, never the browser's list.
  for (const scoutUid of valid.scoutUids) {
    const scout = await callerMembership(db, program, scoutUid);
    if (scout.teamId !== member.teamId) return fail(400, "not_on_team", "A scout you picked is not on your team.");
    if (!isEligible({ uid: scoutUid, primaryRole: scout.primaryRole }, settings)) return fail(400, "not_eligible", "A scout you picked is not eligible for Best Scout.");
  }

  const limit = await consumeRateLimit(db, `showcase-records-write_${caller.uid}`, WRITES_PER_HOUR, HOUR_MS);
  if (!limit.allowed) return fail(429, "rate_limited", "Too many changes. Try again later.");

  const col = db.collection(recommendationsPath(program, member.teamId));
  const wanted = new Set(valid.scoutUids);
  await db.runTransaction(async (txn) => {
    const existing = await txn.get(col.where("recommenderUid", "==", caller.uid).where("seasonId", "==", seasonId));
    const keep = new Set<string>();
    for (const doc of existing.docs) {
      const scoutUid = (doc.data() as Record<string, unknown>).scoutUid;
      if (typeof scoutUid === "string" && wanted.has(scoutUid)) keep.add(scoutUid);
      else txn.delete(doc.ref);
    }
    for (const scoutUid of wanted) {
      if (keep.has(scoutUid)) continue;
      txn.set(col.doc(`${seasonId}_${caller.uid}_${scoutUid}`), { seasonId, recommenderUid: caller.uid, scoutUid, updatedAt: now() });
    }
  });
  return { status: 200, body: { ok: true, teamId: member.teamId, seasonId, mine: valid.scoutUids } };
}

export type WinnerInput = { program?: unknown; seasonId?: unknown; uid?: unknown; score?: unknown };

export async function saveWinner(db: Firestore, caller: AchievementCaller, input: WinnerInput, now: () => number = Date.now): Promise<RouteResult> {
  const p = programOf(input.program);
  if (!p.ok) return p.result;
  const { program } = p;
  if (!isSeasonId(input.seasonId)) return fail(400, "invalid_season", "Say which game this is for.");
  const member = await callerMembership(db, program, caller.uid);
  if (!member.teamId || (!caller.isPlatformOwner && !member.isAdmin)) return fail(403, "forbidden", "Only a team admin can record the Best Scout winner.");
  if (typeof input.uid !== "string" || !input.uid || input.uid.length > 128) return fail(400, "invalid_winner", "Pick a team member.");
  const score = input.score === null || input.score === undefined ? null : input.score;
  if (score !== null && (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 1000)) return fail(400, "invalid_score", "The score is not valid.");
  const winner = await callerMembership(db, program, input.uid);
  if (winner.teamId !== member.teamId) return fail(400, "not_on_team", "That person is not on your team.");

  const limit = await consumeRateLimit(db, `showcase-records-write_${caller.uid}`, WRITES_PER_HOUR, HOUR_MS);
  if (!limit.allowed) return fail(429, "rate_limited", "Too many changes. Try again later.");

  const teamId = member.teamId;
  const ref = db.doc(`${winnersPath(program, teamId)}/${input.seasonId}`);
  const winnerUid = input.uid;
  const seasonId = input.seasonId;
  await db.runTransaction(async (txn) => {
    const before = await txn.get(ref);
    const prior = before.exists ? winnerOf(seasonId, before.data() as Record<string, unknown>) : null;
    txn.set(ref, { seasonId, uid: winnerUid, score, recordedAt: now(), recordedBy: caller.uid });
    txn.set(
      db.collection(auditPath(program)).doc(),
      teamAuditDoc(teamId, caller.uid, caller.name ?? member.name ?? "Admin", "record-showcase-winner", { teamId, seasonId, targetUid: winnerUid, targetName: winner.name ?? "" }, prior ? { seasonId, replaced: true } : null, { seasonId, score }),
    );
  });
  return { status: 200, body: { ok: true, teamId, winner: { seasonId, uid: winnerUid, score, recordedAt: null } satisfies ShowcaseWinner } };
}

export async function clearWinner(db: Firestore, caller: AchievementCaller, input: { program?: unknown; seasonId?: unknown }): Promise<RouteResult> {
  const p = programOf(input.program);
  if (!p.ok) return p.result;
  const { program } = p;
  if (!isSeasonId(input.seasonId)) return fail(400, "invalid_season", "Say which game this is for.");
  const member = await callerMembership(db, program, caller.uid);
  if (!member.teamId || (!caller.isPlatformOwner && !member.isAdmin)) return fail(403, "forbidden", "Only a team admin can clear the Best Scout winner.");
  const limit = await consumeRateLimit(db, `showcase-records-write_${caller.uid}`, WRITES_PER_HOUR, HOUR_MS);
  if (!limit.allowed) return fail(429, "rate_limited", "Too many changes. Try again later.");

  const teamId = member.teamId;
  const seasonId = input.seasonId;
  const ref = db.doc(`${winnersPath(program, teamId)}/${seasonId}`);
  await db.runTransaction(async (txn) => {
    const before = await txn.get(ref);
    if (!before.exists) return;
    txn.delete(ref);
    txn.set(db.collection(auditPath(program)).doc(), teamAuditDoc(teamId, caller.uid, caller.name ?? member.name ?? "Admin", "clear-showcase-winner", { teamId, seasonId }, { seasonId }, null));
  });
  return { status: 200, body: { ok: true, teamId, seasonId } };
}
