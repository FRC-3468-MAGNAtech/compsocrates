import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { PROGRAMS } from "@/config/programs";
import type { ProgramId } from "@/config/programs/types";
import { EMPTY_SHOWCASE_SETTINGS, parseShowcaseSettings, validateShowcaseInput, type ShowcaseSettings } from "@/lib/achievements/showcase";
import { callerMembership, programOf, type AchievementCaller, type RouteResult } from "@/lib/server/achievement-config";
import { teamAuditDoc } from "@/lib/server/audit";
import { consumeRateLimit } from "@/lib/server/rate-limit";

/**
 * T-046: a team's Best Scout settings, `teams/{teamId}/showcaseConfig/main` (the other program: the same under its own prefix). The same pattern as the achievement
 * settings (`lib/server/achievement-config.ts`): written and read ONLY here, through the Admin SDK; the Firestore rules deny clients (the catch-all) and nothing is added
 * to them. READ: any signed-in caller gets the effective settings of THEIR OWN active team (never a team id from the client); no team gets the defaults. WRITE: a team admin
 * (or the platform owner) of the caller's team; validated here; `expectedVersion` must equal the stored version or the answer is 409 `conflict`; the audit entry is
 * written in the same transaction. Nothing outside `{prefix}teams/{teamId}/showcaseConfig/main` and `{prefix}auditLog` is written.
 */

const HOUR_MS = 60 * 60 * 1000;
const WRITES_PER_HOUR = 30;
const READS_PER_HOUR = 600;

const fail = (status: number, code: string, error: string, extra: Record<string, unknown> = {}): RouteResult => ({ status, body: { ok: false, code, error, ...extra } });

export const showcaseConfigPath = (program: ProgramId, teamId: string) => `${PROGRAMS[program].firestorePrefix}teams/${teamId}/showcaseConfig/main`;
const auditPath = (program: ProgramId) => `${PROGRAMS[program].firestorePrefix}auditLog`;

export async function readShowcaseConfig(db: Firestore, caller: AchievementCaller, programInput: unknown): Promise<RouteResult> {
  const p = programOf(programInput);
  if (!p.ok) return p.result;
  const limit = await consumeRateLimit(db, `showcase-read_${caller.uid}`, READS_PER_HOUR, HOUR_MS);
  if (!limit.allowed) return fail(429, "rate_limited", "Too many requests. Try again later.");
  const member = await callerMembership(db, p.program, caller.uid);
  if (!member.teamId) return { status: 200, body: { ok: true, teamId: null, canEdit: false, settings: EMPTY_SHOWCASE_SETTINGS } };
  const snap = await db.doc(showcaseConfigPath(p.program, member.teamId)).get();
  return { status: 200, body: { ok: true, teamId: member.teamId, canEdit: member.isAdmin || caller.isPlatformOwner, settings: snap.exists ? parseShowcaseSettings(snap.data()) : EMPTY_SHOWCASE_SETTINGS } };
}

export type ShowcaseSaveInput = {
  program?: unknown;
  expectedVersion?: unknown;
  eligibleRoles?: unknown;
  includeUids?: unknown;
  excludeUids?: unknown;
  weights?: unknown;
  minSessions?: unknown;
  recommenderRoles?: unknown;
  recommenderUids?: unknown;
  recommendationBonus?: unknown;
  relatedGames?: unknown;
};

export async function saveShowcaseConfig(db: Firestore, caller: AchievementCaller, input: ShowcaseSaveInput, now: () => number = Date.now): Promise<RouteResult> {
  const p = programOf(input.program);
  if (!p.ok) return p.result;
  const { program } = p;

  // Who may write, and for which team: from the caller's own document, never from the request.
  const member = await callerMembership(db, program, caller.uid);
  if (!member.teamId || (!caller.isPlatformOwner && !member.isAdmin)) return fail(403, "forbidden", "Only a team admin can change the Best Scout settings.");

  const expected = input.expectedVersion;
  if (typeof expected !== "number" || !Number.isInteger(expected) || expected < 0) return fail(400, "invalid_version", "Missing the version you started from.");
  const valid = validateShowcaseInput(input);
  if (!valid.ok) return fail(400, valid.code, valid.error);

  const limit = await consumeRateLimit(db, `showcase-write_${caller.uid}`, WRITES_PER_HOUR, HOUR_MS);
  if (!limit.allowed) return fail(429, "rate_limited", "Too many changes. Try again later.");

  const teamId = member.teamId;
  const ref = db.doc(showcaseConfigPath(program, teamId));
  const outcome = await db.runTransaction(async (txn) => {
    const snap = await txn.get(ref);
    const current: ShowcaseSettings = snap.exists ? parseShowcaseSettings(snap.data()) : EMPTY_SHOWCASE_SETTINGS;
    if (current.version !== expected) return { conflict: current };
    const next: ShowcaseSettings = {
      version: current.version + 1,
      eligibleRoles: valid.eligibleRoles,
      includeUids: valid.includeUids,
      excludeUids: valid.excludeUids,
      weights: valid.weights,
      minSessions: valid.minSessions,
      recommenderRoles: valid.recommenderRoles,
      recommenderUids: valid.recommenderUids,
      recommendationBonus: valid.recommendationBonus,
      // T-234: an older page leaves the list out; keep what is stored.
      relatedGames: valid.relatedGames ?? current.relatedGames,
      updatedAt: now(),
      updatedBy: caller.uid,
    };
    txn.set(ref, next);
    // The audit entry names counts, never the people on the lists.
    const summary = (s: ShowcaseSettings) => ({
      version: s.version,
      roles: s.eligibleRoles,
      included: s.includeUids.length,
      excluded: s.excludeUids.length,
      weights: s.weights,
      minSessions: s.minSessions,
      recommenderRoles: s.recommenderRoles,
      recommenders: s.recommenderUids.length,
      recommendationBonus: s.recommendationBonus,
      relatedGames: s.relatedGames,
    });
    txn.set(db.collection(auditPath(program)).doc(), teamAuditDoc(teamId, caller.uid, caller.name ?? member.name ?? "Admin", "edit-showcase", { teamId }, summary(current), summary(next)));
    return { saved: next };
  });
  if ("conflict" in outcome) return fail(409, "conflict", "Someone else changed the Best Scout settings while you were editing.", { settings: outcome.conflict });
  return { status: 200, body: { ok: true, teamId, settings: outcome.saved } };
}
