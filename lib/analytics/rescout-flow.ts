import { normalizeEventKey } from "@/config/event";
import { appMatchToCs, normalizeCsMatchId } from "@/data/cs/match-id";
import { isDeletedRescout, isSubmittedRescout, type Rescout, type RescoutAlliance } from "@/lib/analytics/rescouts";
import type { LibraryAlliance } from "@/lib/match-library";
import type { MatchRow } from "@/lib/practice-match-rows";

// The Practice Scouting side of a re-scout (T-042): turn a stored request into a one-robot practice session, and the finished session into the
// values written back onto the request (CS `app/practice-scouting`, the `rescoutId` flow). Pure, so it is unit tested.

/** The Accuracy Verification page, which starts a re-scout and which a finished or failed re-scout returns to. A program without it has no re-scout flow. */
export const ACCURACY_VERIFICATION_PATH = "/analytics/accuracy-verification";

export type RescoutTarget = {
  id: string;
  eventKey: string;
  eventName: string;
  matchKey: string;
  alliance: RescoutAlliance;
  teamNumber: number;
  /** The stored `game` ("REBUILT"); may be blank on an old request. */
  game: string;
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
    target: { id: rescout.id, eventKey: rescout.eventKey, eventName: rescout.eventName, matchKey, alliance: rescout.alliance, teamNumber: rescout.teamNumber, game: rescout.game },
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

/**
 * What a finished one-robot re-scout records on its session. One robot is not an alliance, so there is NO accuracy (it would compare one robot with the whole
 * alliance's score and drag the scout's averages down); the robot's own score is kept, and the alliance accuracy comes later from `groupRescouts`.
 */
export function rescoutOutcome(args: { robotScore: number; official: Pick<LibraryAlliance, "score" | "penaltyPoints" | "scoreKnown">; scoringEnabled: boolean }) {
  const { robotScore, official, scoringEnabled } = args;
  const known = official.scoreKnown !== false;
  return {
    accuracy: null,
    scoutedTotal: scoringEnabled ? robotScore : null,
    officialScore: scoringEnabled && known ? official.score : null,
    penaltyPoints: scoringEnabled && known ? official.penaltyPoints : null,
  };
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
