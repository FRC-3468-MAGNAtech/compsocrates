import type { RescoutGroup } from "@/lib/analytics/rescouts";
import type { ScoutEntry } from "@/lib/scout-entries";

// T-099: the verdict on a re-scouted alliance. Pure, so it is unit tested (rescout-verdict.test.ts).
//
// Owner rules (2026-12-05, vault note Decisions "T-099"):
//  1. The re-scout is ACCURATE when its alliance accuracy is at or above the live alliance accuracy, or, when the live accuracy is above 95, when it is 95 or above.
//  2. An accurate re-scout is then CHECKED for similarity: each robot's score from the live scout and from the re-scouter is compared, and the alliance's mean similarity
//     must reach 95 minus the distance between the two alliance accuracies (100 and 100 need 95; 90 and 100 need 85). "For now": the numbers are constants below.
//  3. Passed: the alliance is closed (no further re-scout) and its original scouts are verified. Failed: its original scouts are flagged (with a suspicion share per
//     scout) and the match is left out of stats until a later re-scout passes. A re-scout that is not accurate, or cannot be checked, keeps the alliance open and flags no one.

/** The similarity the check needs when the live and the re-scout accuracy are equal. */
export const SIMILARITY_BASE_PERCENT = 95;
/** A live accuracy above this is "verified" by a re-scout at or above this instead of at or above the live accuracy. */
export const ACCURATE_CAP_PERCENT = 95;

/** `pending`: not every robot is re-scouted. `unconfirmed`: not accurate by rule 1, or it cannot be checked. `failed`/`passed`: the similarity check. */
export type RescoutVerdictStatus = "pending" | "unconfirmed" | "failed" | "passed";

/** The live scout's side of one robot: the score they gave it and who they are. */
export type OriginalRobot = { teamNumber: number; score: number | null; scoutId: string; scoutName: string };

export type RobotSimilarity = OriginalRobot & { rescoutScore: number | null; similarity: number | null };

export type ScoutSuspicion = { teamNumber: number; scoutId: string; scoutName: string; similarity: number; /** Share (percent, whole) of the alliance's total dissimilarity: the higher, the likelier this scout skewed. */ suspicion: number };

export type RescoutVerdict = {
  status: RescoutVerdictStatus;
  originalAccuracy: number | null;
  rescoutAccuracy: number | null;
  /** Rule 1; null until both accuracies are known. */
  accurate: boolean | null;
  /** The mean similarity the check needs, whole percent; null when the check did not run. */
  required: number | null;
  /** The alliance's mean similarity, whole percent; null when the check did not run. */
  similarity: number | null;
  robots: RobotSimilarity[];
  /** Every original scout of a failed alliance, most suspicious first; empty otherwise. */
  suspects: ScoutSuspicion[];
};

const whole = (n: number): number => Math.round(n);

/** Rule 1, on the whole percents the page shows. */
export function isAccurateRescout(originalAccuracy: number, rescoutAccuracy: number): boolean {
  const original = whole(originalAccuracy);
  const rescout = whole(rescoutAccuracy);
  return rescout >= original || (original > ACCURATE_CAP_PERCENT && rescout >= ACCURATE_CAP_PERCENT);
}

/** Rule 2's pass mark: `95 - |rescout - original|` (whole percents), never below 0. */
export function requiredSimilarity(originalAccuracy: number, rescoutAccuracy: number): number {
  return Math.max(0, SIMILARITY_BASE_PERCENT - Math.abs(whole(rescoutAccuracy) - whole(originalAccuracy)));
}

/** One robot: `1 - |new - old| / max(new, old)` as a percent (two equal scores, zero included, are 100); null when a score is missing. */
export function robotSimilarity(originalScore: number | null, rescoutScore: number | null): number | null {
  if (originalScore === null || rescoutScore === null || !Number.isFinite(originalScore) || !Number.isFinite(rescoutScore)) return null;
  if (originalScore === rescoutScore) return 100;
  const top = Math.max(originalScore, rescoutScore);
  if (top <= 0) return 0;
  return Math.max(0, (1 - Math.abs(originalScore - rescoutScore) / top) * 100);
}

/** The suspicion shares: each scout's part of the total dissimilarity (100 - similarity); equal shares when every robot is identical. */
export function suspicionShares(robots: readonly RobotSimilarity[]): ScoutSuspicion[] {
  const scored = robots.filter((r): r is RobotSimilarity & { similarity: number } => r.similarity !== null);
  const deficits = scored.map((r) => 100 - r.similarity);
  const total = deficits.reduce((a, b) => a + b, 0);
  return scored
    .map((r, i) => ({
      teamNumber: r.teamNumber,
      scoutId: r.scoutId,
      scoutName: r.scoutName,
      similarity: whole(r.similarity),
      suspicion: total > 0 ? whole((deficits[i] / total) * 100) : whole(100 / scored.length),
    }))
    .sort((a, b) => b.suspicion - a.suspicion || a.teamNumber - b.teamNumber);
}

const EMPTY: Pick<RescoutVerdict, "required" | "similarity" | "robots" | "suspects"> = { required: null, similarity: null, robots: [], suspects: [] };

/**
 * The verdict for one alliance. `originals` maps each robot to the live scout's score and identity (the earliest real-event entry for it).
 * `originalAccuracy` is the live alliance accuracy in percent (null when unknown).
 */
export function rescoutVerdict(group: Pick<RescoutGroup, "complete" | "accuracy" | "rescouts">, originalAccuracy: number | null, originals: ReadonlyMap<number, OriginalRobot>): RescoutVerdict {
  const rescoutAccuracy = group.accuracy;
  const base = { originalAccuracy, rescoutAccuracy };
  if (!group.complete || rescoutAccuracy === null) return { status: "pending", accurate: null, ...base, ...EMPTY };
  if (originalAccuracy === null) return { status: "unconfirmed", accurate: null, ...base, ...EMPTY };
  const accurate = isAccurateRescout(originalAccuracy, rescoutAccuracy);
  if (!accurate) return { status: "unconfirmed", accurate, ...base, ...EMPTY };

  const robots: RobotSimilarity[] = group.rescouts.map((r) => {
    const original = originals.get(r.teamNumber);
    return {
      teamNumber: r.teamNumber,
      score: original?.score ?? null,
      scoutId: original?.scoutId ?? "",
      scoutName: original?.scoutName ?? "",
      rescoutScore: r.scoutedScore,
      similarity: robotSimilarity(original?.score ?? null, r.scoutedScore),
    };
  });
  // Every robot needs both scores: a partial check could pass or fail an alliance on one robot.
  if (robots.length === 0 || robots.some((r) => r.similarity === null)) return { status: "unconfirmed", accurate, ...base, required: null, similarity: null, robots, suspects: [] };

  const similarity = whole(robots.reduce((sum, r) => sum + (r.similarity ?? 0), 0) / robots.length);
  const required = requiredSimilarity(originalAccuracy, rescoutAccuracy);
  const passed = similarity >= required;
  return { status: passed ? "passed" : "failed", accurate, ...base, required, similarity, robots, suspects: passed ? [] : suspicionShares(robots) };
}

/** An alliance whose verdict passed needs no further re-scout; every other state may be re-scouted. */
export const isClosedVerdict = (verdict: Pick<RescoutVerdict, "status"> | null | undefined): boolean => verdict?.status === "passed";

/** The live alliance accuracy (percent) from its entries: the best `accuracy` among them, as the High Accuracy list takes it; null when none is complete. */
export function allianceAccuracyOf(entries: readonly Pick<ScoutEntry, "accuracy">[]): number | null {
  let best: number | null = null;
  for (const e of entries) {
    const a = e.accuracy;
    if (a && a.status === "complete" && a.value !== null && Number.isFinite(a.value)) best = Math.max(best ?? 0, a.value * 100);
  }
  return best;
}
