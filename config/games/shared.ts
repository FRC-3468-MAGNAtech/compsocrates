import type { GameIncident } from "@/config/games/definition";

/**
 * Game-independent tuning constants that CS applies to every game (declarative config only).
 * Sources: app/utils/scoutVerification.ts, predictionEngine.ts, scoutAccuracy.ts, performanceReliability.ts,
 * stats-calculator.ts, scoutingFlags.ts.
 */

/** A lead scout's entry verifies a junior's when this share of metrics are within tolerance (scoutVerification.ts). */
export const VERIFICATION_THRESHOLD = 0.85;

/** `key` is a dotted path into the CS doc. Identical for every game in CS today. */
export const DEFAULT_VERIFICATION_METRICS = [
  { key: "auto.estimatedFuel", label: "Auto Fuel", tolerance: 2 },
  { key: "teleop.estimatedFuel", label: "Teleop Fuel", tolerance: 4 },
  { key: "endgame.estimatedFuel", label: "Endgame Fuel", tolerance: 2 },
  { key: "auto.successfulClimb", label: "Auto Climb", tolerance: 0 },
  { key: "endgame.status", label: "Endgame Status", tolerance: 0 },
] as const;

/** Text values `normalizeComparable` maps to a number when comparing non-numeric metrics (scoutVerification.ts). */
export const VERIFICATION_STATUS_LEVELS = {
  /** Compared as 0. */
  none: ["", "none", "not parked"],
  /** Compared as 1 when equal to "level-1" or when the text contains one of these fragments. */
  level1: { equals: "level-1", includes: ["shallow", "park"] },
  level2: { equals: "level-2" },
  /** Compared as 3 when equal to "level-3" or when the text contains this fragment. */
  level3: { equals: "level-3", includes: ["deep"] },
} as const;

/** Tactical prediction (predictionEngine.ts). */
export const PREDICTION = {
  confidenceTiers: [75, 85, 90],
  defaultConfidenceTier: 85,
  /** Estimated points at or above this make a team an Offense robot. */
  offenseMinPoints: 25,
  /** Below Offense: Feeder when climb successes reach this share of rows (at least 1), otherwise Defense. */
  feederMinClimbShare: 0.5,
  /** A row counts as a climb success when `endgame.status` matches this (case-insensitive) or `auto.successfulClimb` is set. */
  climbSuccessStatusPattern: "level|deep|shallow|park",
  /** Used when no row records a starting position. */
  fallbackStartingPosition: { defense: "middle", other: "outpost-side" },
} as const;

/** Scout accuracy score (scoutAccuracy.ts). */
export const SCOUT_ACCURACY = {
  environmentWeights: { trial: 0.5, competitive: 0.8, real: 1.0 },
  priorMatches: 5,
  priorAccuracy: 0.8,
  minMatches: 5,
  highAccuracyThreshold: 0.9,
  lowAccuracyThreshold: 0.7,
  highConfidenceBonus: 1.1,
  lowAccuracyPenalty: 0.5,
  /** Verification feeds the accuracy score with these overrides (scoutVerification.ts `buildVerificationAccuracy`). */
  verification: { minMatches: 3, highAccuracyThreshold: 0.9 },
  confidence: { highMinHighAccuracyMatches: 6, mediumMinHighAccuracyMatches: 3 },
  /** Display-accuracy cut-offs per mode. */
  statusThresholds: {
    competitive: { certified: 80, studentIntervention: 51 },
    default: { excellent: 90, good: 75, studentIntervention: 51 },
  },
} as const;

/** Misc analytics thresholds. */
export const ANALYTICS_THRESHOLDS = {
  /** performanceReliability.ts: fewer entries than this is a small sample. */
  sampleWarning: 3,
  /** stats-calculator.ts: a scout whose average accuracy (percent) is at least this counts as ready. */
  readyScoutAccuracyPercent: 80,
  /** scoutingFlags.ts `shouldExcludeEntryFromStats` default minimum accuracy (percent; unused by CS, kept for parity). */
  minimumAccuracyPercent: 75,
} as const;

/** One compared metric of the lead-versus-junior verification (`key` is a dotted CS doc path; a difference up to `tolerance` counts as a match). */
export type VerificationMetricSpec = { key: string; label: string; tolerance: number };

/** A game's own lead-versus-junior verification metrics and pass share. A game without one uses `DEFAULT_VERIFICATION_METRICS` and `VERIFICATION_THRESHOLD`. */
export type GameVerification = { metrics: readonly VerificationMetricSpec[]; threshold?: number };

/** One field in a rescout comparison. `key` is a dotted CS doc path. */
export type RescoutFieldSpec = {
  key: string;
  label: string;
  /** `sum` (T-290): a list compared by its total (a tally list's balls, a field map's placements); a plain number counts as itself. */
  kind: "number" | "boolean" | "string" | "array" | "sum";
  weight: number;
  /**
   * The field is left out of the comparison (it adds nothing to the difference and nothing to the total weight) when the ORIGINAL entry holds no value for it.
   * For an objective the alliance scores and only one scout per alliance records (`allianceRoles`): the other scout's entry stores it absent, and an absent value
   * is not a zero the re-scout contradicts.
   */
  skipWhenAbsent?: boolean;
  /**
   * T-386: for a `sum` row, the field holding the scout's own count of the same balls (`overrideKey` of the tally list). When it is above 0 it is the row's value,
   * exactly as the score reads it, so 2 balls counted by hand and one volley of 2 are the same 2.
   */
  overrideKey?: string;
};

/** Weight CS gives each kind unless a field overrides it (rescoutComparison.ts). */
export const RESCOUT_DEFAULT_WEIGHTS = { number: 1, boolean: 1, string: 1, array: 0.25, sum: 1 } as const;

const spec = (kind: RescoutFieldSpec["kind"]) => (key: string, label: string, weight: number = RESCOUT_DEFAULT_WEIGHTS[kind]): RescoutFieldSpec => ({
  key,
  label,
  kind,
  weight,
});
export const rescoutNumber = spec("number");
export const rescoutBoolean = spec("boolean");
export const rescoutString = spec("string");
export const rescoutArray = spec("array");
export const rescoutSum = spec("sum");

/**
 * CS's list of things that occurred in a match (`incidents: string[]`), identical in all three games' forms. The `statRoles` are how the
 * analytics read them (a robot failure for the reliability pill, `died` ... for the auto-flag rules); the two cards carry none.
 */
export const STANDARD_INCIDENTS = [
  { value: "died", label: "Died During Match", statRoles: ["reliability", "died"] },
  { value: "never-started", label: "Never Started Match", statRoles: ["reliability", "neverStarted"] },
  { value: "disabled", label: "Disabled by FRC", statRoles: ["reliability", "disabled"] },
  { value: "recovered", label: "Recovered from Freeze", statRoles: ["reliability", "recoveredFromFreeze"] },
  { value: "tipped", label: "Tipped Over", statRoles: ["reliability"] },
  { value: "yellow-card", label: "Yellow Card" },
  { value: "red-card", label: "Red Card" },
] as const satisfies readonly GameIncident[];

/** The practice flow's easy / medium / hard cut-offs for an alliance score (`practice-scouting scoreToDifficulty`): the same for REBUILT and REEFSCAPE. */
export const DEFAULT_DIFFICULTY_THRESHOLDS = { easyMax: 200, mediumMax: 400 } as const;
