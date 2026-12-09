import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { PROGRAMS } from "@/config/programs";
import type { ProgramId } from "@/config/programs/types";
import { canonicalEventKey } from "@/lib/events/event-key";
import { programPath } from "@/lib/firebase/paths";
import { canEditJudgeBook, judgeBookEditGrants } from "@/lib/judge-book/model";
import { MembershipError, pointerOf } from "@/lib/memberships/model";
import { EMPTY_RECAP_CONFIG, parseRecapConfig, validateRecapInput, type RecapConfig } from "@/lib/recap/awards";
import { teamAuditDoc } from "@/lib/server/audit";
import { standingOnTeam } from "@/lib/server/judge-book-flows";
import { readCoachPowers } from "@/lib/server/coach-powers";
import { withCoachPowers } from "@/lib/roles";
import { flowFail, runFlow, type Actor, type FlowResult } from "@/lib/server/membership-flows";
import { parseProgram } from "@/lib/server/memberships";
import { consumeRateLimit } from "@/lib/server/rate-limit";

/**
 * T-113: a team's manual awards and recap dates, `teams/{teamId}/recapConfig/main` (the other program: the same under its own prefix). The same pattern as the outreach windows: written and
 * read ONLY here, through the Admin SDK; the Firestore rules deny clients (the catch-all) and nothing is added to them. The team is always the caller's OWN active team (the pointer on their user
 * document), never an id from the request.
 *
 * READ (`action: "read"`): any member of that team gets the document and whether they may edit it (a person with no team gets none). WRITE (`action: "save"`): whoever may edit the Judge Book
 * (a team admin, Team Coach, Team Mentor, Judge Awards member or a member the team granted `judge-book-edit`); the whole submission is validated by `lib/recap/awards.ts`; `expectedVersion` must
 * equal the stored version or the answer is 409 `conflict`; the audit entry is written in the same transaction (counts only: it holds no person). Nothing outside
 * `{prefix}teams/{teamId}/recapConfig/main` and `{prefix}auditLog` is written. ONE implementation for both programs: `program` only picks the paths and the event-key shape.
 */

const HOUR_MS = 60 * 60 * 1000;
export const RECAP_WRITES_PER_HOUR = 60;
export const RECAP_READS_PER_HOUR = 600;
const TEAM_ID = /^[A-Za-z0-9_-]{1,40}$/;

export type RecapConfigInput = { program?: unknown; action?: unknown; expectedVersion?: unknown; awards?: unknown; recapDates?: unknown; seasons?: unknown };

export const recapConfigPath = (program: ProgramId, teamId: string) => `${programPath(program, "teams")}/${teamId}/recapConfig/main`;

const ok = (body: Record<string, unknown>): FlowResult => ({ status: 200, body: { ok: true, ...body } });
const none = (): FlowResult => ok({ teamId: null, canEdit: false, config: EMPTY_RECAP_CONFIG });

export async function recapConfigFlow(db: Firestore, actor: Actor, input: RecapConfigInput, nowMs: number = Date.now()): Promise<FlowResult> {
  return runFlow(async () => {
    const parsed = parseProgram(input.program);
    if (!parsed.ok) throw new MembershipError(parsed.status, parsed.code, parsed.error);
    const program = parsed.program;
    if (input.action !== "read" && input.action !== "save") throw new MembershipError(400, "invalid_action", "Unknown action.");
    const saving = input.action === "save";
    const canon = (key: string) => canonicalEventKey(PROGRAMS[program].event.keyShape, key);

    // Cheap refusals first: the version and the submission are checked before any read or write is spent.
    let valid: ReturnType<typeof validateRecapInput> | null = null;
    if (saving) {
      const expected = input.expectedVersion;
      if (typeof expected !== "number" || !Number.isInteger(expected) || expected < 0) return flowFail(400, "invalid_version", "Missing the version you started from.");
      valid = validateRecapInput(input, canon);
      if (!valid.ok) return flowFail(400, valid.code, valid.error);
    }

    const limit = await consumeRateLimit(db, `${saving ? "recap-write" : "recap-read"}_${actor.uid}`, saving ? RECAP_WRITES_PER_HOUR : RECAP_READS_PER_HOUR, HOUR_MS, nowMs);
    if (!limit.allowed) return flowFail(429, "rate_limited", "Too many requests. Try again later.");

    const userSnap = await db.doc(`${programPath(program, "users")}/${actor.uid}`).get();
    const user = userSnap.exists ? (userSnap.data() as Record<string, unknown>) : undefined;
    const pointer = pointerOf(user);
    const teamId = TEAM_ID.test(pointer) ? pointer : "";
    if (!teamId) return saving ? flowFail(403, "no_team", "You're not on a team account.") : none();

    const teamRef = db.doc(`${programPath(program, "teams")}/${teamId}`);
    const teamSnap = await teamRef.get();
    const standing = teamSnap.exists ? standingOnTeam(program, actor.uid, teamId, user, undefined) : null;
    if (!standing) return saving ? flowFail(403, "not_a_member", "You are not on that team.") : none();
    // T-221: a Team Mentor without Team Coach powers counts as a Match Scout.
    const editor = withCoachPowers(standing.editor, await readCoachPowers(db, program, teamId, actor.uid));
    const canEdit = canEditJudgeBook(editor, judgeBookEditGrants((teamSnap.data() ?? {}).formAccessOverrides));

    const ref = db.doc(recapConfigPath(program, teamId));
    if (!saving) {
      const snap = await ref.get();
      return ok({ teamId, canEdit, config: snap.exists ? parseRecapConfig(snap.data(), canon) : EMPTY_RECAP_CONFIG });
    }

    if (!canEdit) return flowFail(403, "forbidden", "Only a team admin, Team Coach, Team Mentor, Judge Awards member or a member granted Judge Book access can change awards.");
    if (!valid || !valid.ok) return flowFail(400, "invalid_awards", "The list of awards is not valid.");
    const expected = input.expectedVersion as number;
    const auditRef = db.collection(programPath(program, "auditLog")).doc();
    const outcome = await db.runTransaction(async (txn) => {
      const snap = await txn.get(ref);
      const current: RecapConfig = snap.exists ? parseRecapConfig(snap.data(), canon) : EMPTY_RECAP_CONFIG;
      if (current.version !== expected) return { conflict: current };
      const next: RecapConfig = { version: current.version + 1, awards: valid.awards, recapDates: valid.recapDates, seasons: valid.seasons, updatedAt: nowMs, updatedBy: actor.uid };
      txn.set(ref, next);
      const summary = (c: RecapConfig) => ({ version: c.version, awards: c.awards.length, dates: Object.keys(c.recapDates).length, seasons: Object.keys(c.seasons).length });
      txn.set(auditRef, teamAuditDoc(teamId, actor.uid, standing.name || actor.name || "A member", "edit-recap-awards", { teamId }, summary(current), summary(next)));
      return { saved: next };
    });
    if ("conflict" in outcome) return flowFail(409, "conflict", "Someone else changed the awards while you were editing.", { config: outcome.conflict });
    return ok({ teamId, canEdit, config: outcome.saved });
  });
}
