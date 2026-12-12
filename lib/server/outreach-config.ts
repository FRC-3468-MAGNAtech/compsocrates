import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { PROGRAMS } from "@/config/programs";
import type { ProgramId } from "@/config/programs/types";
import { EMPTY_OUTREACH_SETTINGS, parseOutreachSettings, validateOutreachInput, type OutreachSettings } from "@/lib/scout-stats/outreach";
import { callerMembership, programOf, type AchievementCaller, type RouteResult } from "@/lib/server/achievement-config";
import { teamAuditDoc } from "@/lib/server/audit";
import { consumeRateLimit } from "@/lib/server/rate-limit";

/**
 * T-048: a team's outreach event windows, `teams/{teamId}/outreachConfig/main` (the other program: the same under its own prefix). The same pattern as the achievement and Best Scout
 * settings: written and read ONLY here, through the Admin SDK; the Firestore rules deny clients (the catch-all) and nothing is added to them. READ: any signed-in caller gets the
 * windows of THEIR OWN active team (never a team id from the client); no team gets none. WRITE: a team admin (or the platform owner) of the caller's own team; the whole list is
 * validated here; `expectedVersion` must equal the stored version or the answer is 409 `conflict`; the audit entry is written in the same transaction (event COUNT only: a window holds no
 * person). Nothing outside `{prefix}teams/{teamId}/outreachConfig/main` and `{prefix}auditLog` is written.
 */

const HOUR_MS = 60 * 60 * 1000;
const WRITES_PER_HOUR = 30;
const READS_PER_HOUR = 600;

const fail = (status: number, code: string, error: string, extra: Record<string, unknown> = {}): RouteResult => ({ status, body: { ok: false, code, error, ...extra } });

export const outreachConfigPath = (program: ProgramId, teamId: string) => `${PROGRAMS[program].firestorePrefix}teams/${teamId}/outreachConfig/main`;
const auditPath = (program: ProgramId) => `${PROGRAMS[program].firestorePrefix}auditLog`;

export async function readOutreachConfig(db: Firestore, caller: AchievementCaller, programInput: unknown): Promise<RouteResult> {
  const p = programOf(programInput);
  if (!p.ok) return p.result;
  const limit = await consumeRateLimit(db, `outreach-read_${caller.uid}`, READS_PER_HOUR, HOUR_MS);
  if (!limit.allowed) return fail(429, "rate_limited", "Too many requests. Try again later.");
  const member = await callerMembership(db, p.program, caller.uid);
  if (!member.teamId) return { status: 200, body: { ok: true, teamId: null, canEdit: false, settings: EMPTY_OUTREACH_SETTINGS } };
  const snap = await db.doc(outreachConfigPath(p.program, member.teamId)).get();
  return { status: 200, body: { ok: true, teamId: member.teamId, canEdit: member.isAdmin || caller.isPlatformOwner, settings: snap.exists ? parseOutreachSettings(snap.data()) : EMPTY_OUTREACH_SETTINGS } };
}

export type OutreachSaveInput = { program?: unknown; expectedVersion?: unknown; windows?: unknown };

export async function saveOutreachConfig(db: Firestore, caller: AchievementCaller, input: OutreachSaveInput, now: () => number = Date.now): Promise<RouteResult> {
  const p = programOf(input.program);
  if (!p.ok) return p.result;
  const { program } = p;

  // Who may write, and for which team: from the caller's own document, never from the request.
  const member = await callerMembership(db, program, caller.uid);
  if (!member.teamId || (!caller.isPlatformOwner && !member.isAdmin)) return fail(403, "forbidden", "Only a team admin can change the outreach events.");

  const expected = input.expectedVersion;
  if (typeof expected !== "number" || !Number.isInteger(expected) || expected < 0) return fail(400, "invalid_version", "Missing the version you started from.");
  const valid = validateOutreachInput(input);
  if (!valid.ok) return fail(400, valid.code, valid.error);

  const limit = await consumeRateLimit(db, `outreach-write_${caller.uid}`, WRITES_PER_HOUR, HOUR_MS);
  if (!limit.allowed) return fail(429, "rate_limited", "Too many changes. Try again later.");

  const teamId = member.teamId;
  const ref = db.doc(outreachConfigPath(program, teamId));
  const outcome = await db.runTransaction(async (txn) => {
    const snap = await txn.get(ref);
    const current: OutreachSettings = snap.exists ? parseOutreachSettings(snap.data()) : EMPTY_OUTREACH_SETTINGS;
    if (current.version !== expected) return { conflict: current };
    const next: OutreachSettings = { version: current.version + 1, windows: valid.windows, updatedAt: now(), updatedBy: caller.uid };
    txn.set(ref, next);
    const summary = (s: OutreachSettings) => ({ version: s.version, events: s.windows.length });
    txn.set(db.collection(auditPath(program)).doc(), teamAuditDoc(teamId, caller.uid, caller.name ?? member.name ?? "Admin", "edit-outreach", { teamId }, summary(current), summary(next)));
    return { saved: next };
  });
  if ("conflict" in outcome) return fail(409, "conflict", "Someone else changed the outreach events while you were editing.", { settings: outcome.conflict });
  return { status: 200, body: { ok: true, teamId, settings: outcome.saved } };
}
