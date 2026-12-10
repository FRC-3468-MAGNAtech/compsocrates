import { normalizeEventKey } from "@/config/event";
import { appMatchToCs, normalizeCsMatchId } from "@/data/cs/match-id";
import { rescoutChecks, type AllianceCheck } from "@/lib/analytics/rescout-checks";
import { groupRescouts, isDeletedRescout, isSubmittedRescout, rescoutGroupKey, toRescout, type Rescout, type RescoutAlliance } from "@/lib/analytics/rescouts";
import type { MatchRow } from "@/lib/practice-match-rows";
import type { ScoutEntry } from "@/lib/scout-entries";

// The Practice Scouting side of a re-scout (T-042): turn a stored request into a practice session over the WHOLE alliance, and the finished session into the
// values written back onto the requests (CS `app/practice-scouting`, the `rescoutId` flow). Pure, so it is unit tested.
//
// A re-scout is the alliance: the scout watches the match video and scouts every robot of the alliance in one session, which is graded against the official
// alliance score like any practice session and counts toward the scout's practice accuracy (owner decision, 2026-12-05). Accuracy Verification creates ONE
// pending request for the alliance (its `teamNumber` is the alliance's first robot, the "anchor"); on finishing, the anchor request and one more request per
// other robot are written as submitted, so the grouping, accuracy and Compare rules (lib/analytics/rescouts.ts) see one submitted re-scout per robot as before.

/** The Accuracy Verification page, which starts a re-scout and which a finished or failed re-scout returns to. A program without it has no re-scout flow. */
export const ACCURACY_VERIFICATION_PATH = "/analytics/accuracy-verification";
/** The field-by-field comparison of a re-scouted alliance. */
export const ACCURACY_COMPARE_PATH = "/analytics/accuracy-compare";

export type RescoutTarget = {
  id: string;
  teamId: string;
  eventKey: string;
  eventName: string;
  matchKey: string;
  matchLabel: string;
  alliance: RescoutAlliance;
  /** The anchor robot: the one the request was created with. The session covers the whole alliance this robot belongs to. */
  teamNumber: number;
  /** The stored `game` ("REBUILT"); may be blank on an old request. */
  game: string;
  scoutId: string;
  scoutName: string;
  /** Who scouted the match live, kept on every request written for this re-scout. */
  originalScouts: string[];
  /** T-099: who scouted it live (uids) and the live alliance accuracy at the time of the request; copied onto every request written for this re-scout. */
  originalScoutIds: string[];
  originalAccuracy: number | null;
  /** T-198: the practice session the re-scout verifies (empty for a real-event match); copied onto every request written for this re-scout. */
  originalSessionId: string;
};

export type RescoutTargetResult =
  | { ok: true; target: RescoutTarget }
  | { ok: false; reason: "missing" | "other-team" | "not-yours" | "done" | "invalid" };

/** Why a request cannot be re-scouted now, in words a scout can act on. */
export const RESCOUT_PROBLEM_TEXT: Record<Extract<RescoutTargetResult, { ok: false }>["reason"], string> = {
  missing: "That re-scout request no longer exists. Start a new one from Accuracy Verification.",
  "other-team": "That re-scout request belongs to another team.",
  "not-yours": "That re-scout request was started by someone else. Start your own from Accuracy Verification.",
  done: "That re-scout is already submitted. Pick another robot from Accuracy Verification.",
  invalid: "That re-scout request is missing its match or robot. Start a new one from Accuracy Verification.",
};

/** The request as a target for this person, or the reason it cannot be used. The stored request is the source of truth, never the URL. */
export function rescoutTargetOf(rescout: Rescout | null, who: { teamId: string; uid: string }): RescoutTargetResult {
  if (!rescout || isDeletedRescout(rescout)) return { ok: false, reason: "missing" };
  if (rescout.teamId !== who.teamId) return { ok: false, reason: "other-team" };
  if (rescout.scoutId !== who.uid) return { ok: false, reason: "not-yours" };
  if (isSubmittedRescout(rescout)) return { ok: false, reason: "done" };
  const matchKey = normalizeCsMatchId(rescout.matchKey || rescout.matchLabel);
  if (!rescout.alliance || rescout.teamNumber <= 0 || !matchKey || !normalizeEventKey(rescout.eventKey)) return { ok: false, reason: "invalid" };
  return {
    ok: true,
    target: {
      id: rescout.id,
      teamId: rescout.teamId,
      eventKey: rescout.eventKey,
      eventName: rescout.eventName,
      matchKey,
      matchLabel: rescout.matchLabel,
      alliance: rescout.alliance,
      teamNumber: rescout.teamNumber,
      game: rescout.game,
      scoutId: rescout.scoutId,
      scoutName: rescout.scoutName,
      originalScouts: rescout.originalScouts,
      originalScoutIds: rescout.originalScoutIds,
      originalAccuracy: rescout.originalAccuracy,
      originalSessionId: rescout.originalSessionId,
    },
  };
}

/** The library row (match and alliance) the request points at, when the alliance still lists the robot; null when the match is not in the library. */
export function findRescoutRow(rows: readonly MatchRow[], target: RescoutTarget): MatchRow | null {
  const event = normalizeEventKey(target.eventKey);
  return (
    rows.find(
      (r) =>
        r.alliance === target.alliance &&
        normalizeEventKey(r.eventCode) === event &&
        appMatchToCs(r.matchType, r.matchNumber).matchId === target.matchKey &&
        r.teams.includes(target.teamNumber)
    ) ?? null
  );
}

/** The fields CS writes onto the request when a re-scout is submitted. After this the request counts as re-scouted (`isSubmittedRescout`). */
export function rescoutSubmitPatch(args: {
  sessionId: string;
  robotScore: number | null;
  officialScore: number | null;
  penaltyPoints: number | null;
  target: Pick<RescoutTarget, "matchKey" | "teamNumber" | "alliance">;
  now: number;
}) {
  const { sessionId, robotScore, officialScore, penaltyPoints, target, now } = args;
  return {
    status: "submitted",
    updatedAt: now,
    submittedAt: now,
    practiceSessionId: sessionId,
    scoutedScore: robotScore,
    officialScore,
    penaltyPoints,
    matchKey: target.matchKey,
    teamNumber: target.teamNumber,
    alliance: target.alliance,
  };
}

/** Id of the request written for a non-anchor robot of a whole-alliance re-scout: fixed, so finishing the same session twice (after a failed step) rewrites it instead of adding a copy. */
export const rescoutRobotRequestId = (anchorId: string, teamNumber: number): string => `${anchorId}-${teamNumber}`;

/**
 * Everything a finished whole-alliance re-scout writes to `accuracyRescouts`: the anchor request's submit patch (an update) and one new submitted request for each
 * other robot (a set, with the same fields a request starts with). `robotScores` maps each scouted robot to its score; a robot missing from it (or scoring off)
 * has a null score. The official numbers are the alliance's (null while unknown), the same on every row, as `groupRescouts` expects.
 */
export function rescoutAllianceWrites(args: {
  target: RescoutTarget;
  teams: readonly number[];
  robotScores: ReadonlyMap<number, number>;
  officialScore: number | null;
  penaltyPoints: number | null;
  sessionId: string;
  scoringEnabled: boolean;
  now: number;
}): { anchor: ReturnType<typeof rescoutSubmitPatch>; others: { id: string; data: Record<string, unknown> }[] } {
  const { target, teams, robotScores, officialScore, penaltyPoints, sessionId, scoringEnabled, now } = args;
  const patchFor = (teamNumber: number) =>
    rescoutSubmitPatch({
      sessionId,
      robotScore: scoringEnabled ? (robotScores.get(teamNumber) ?? null) : null,
      officialScore,
      penaltyPoints,
      target: { matchKey: target.matchKey, teamNumber, alliance: target.alliance },
      now,
    });
  return {
    anchor: patchFor(target.teamNumber),
    others: teams
      .filter((team, i) => team !== target.teamNumber && teams.indexOf(team) === i)
      .map((team) => ({
        id: rescoutRobotRequestId(target.id, team),
        data: {
          teamId: target.teamId,
          eventKey: target.eventKey,
          eventName: target.eventName,
          matchLabel: target.matchLabel,
          game: target.game,
          scoutId: target.scoutId,
          scoutName: target.scoutName,
          originalScouts: target.originalScouts,
          originalScoutIds: target.originalScoutIds,
          originalAccuracy: target.originalAccuracy,
          ...(target.originalSessionId ? { originalSessionId: target.originalSessionId } : {}),
          accuracy: null,
          criticalFlag: false,
          createdAt: now,
          ...patchFor(team),
        },
      })),
  };
}

/** The finished re-scout's requests as they are now stored: the anchor's patch over its target, and the other robots' new requests (T-254). */
export function rescoutRowsAfterFinish(target: RescoutTarget, writes: ReturnType<typeof rescoutAllianceWrites>): Rescout[] {
  const anchor = toRescout(target.id, {
    teamId: target.teamId,
    eventKey: target.eventKey,
    eventName: target.eventName,
    matchLabel: target.matchLabel,
    game: target.game,
    scoutId: target.scoutId,
    scoutName: target.scoutName,
    originalScouts: target.originalScouts,
    originalScoutIds: target.originalScoutIds,
    originalAccuracy: target.originalAccuracy,
    originalSessionId: target.originalSessionId,
    ...writes.anchor,
  });
  return [anchor, ...writes.others.map((o) => toRescout(o.id, o.data))];
}

export type RescoutFinishResult = {
  /** The re-scout's alliance accuracy against the official score (the same number Accuracy Verification shows); null without an official score. */
  rescoutAccuracy: number | null;
  /** The similarity check; null for a real-event re-scout, whose live entries are not read on the finish screen (Accuracy Verification shows it). */
  check: AllianceCheck | null;
};

/**
 * T-254: what a finished re-scout shows at once. `originalEntries` are the entries of the practice session it verifies (for a real-event re-scout, pass none).
 * The same grouping and verdict as Accuracy Verification, over the requests just written.
 */
export function rescoutFinishResult(target: RescoutTarget, rows: readonly Rescout[], originalEntries: readonly ScoutEntry[], allianceSize?: number): RescoutFinishResult {
  const key = rescoutGroupKey(target.eventKey, target.matchKey, target.alliance, target.originalSessionId);
  const group = groupRescouts(rows, allianceSize).get(key);
  const check = target.originalSessionId ? (rescoutChecks(rows, originalEntries, allianceSize).get(key) ?? null) : null;
  return { rescoutAccuracy: group?.accuracy ?? null, check };
}

/** The Accuracy Compare address for one re-scouted alliance; `sessionId` for a practice session's re-scout (T-254). */
export function accuracyCompareHref(target: Pick<RescoutTarget, "eventKey" | "matchKey" | "alliance" | "originalSessionId">): string {
  const params = new URLSearchParams({ eventKey: target.eventKey, matchKey: target.matchKey, alliance: target.alliance });
  if (target.originalSessionId) params.set("sessionId", target.originalSessionId);
  return `${ACCURACY_COMPARE_PATH}?${params.toString()}`;
}
