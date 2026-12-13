import type { EventMatch } from "@/lib/events/types";
import { RESCOUT_FLAG_EXPLANATION, RESCOUT_FLAG_ID, RESCOUT_FLAG_TITLE } from "@/lib/analytics/rescout-flag";
import type { AccuracyResult, ScoutEntry } from "@/lib/scout-entries";
import { getBuiltinForm } from "@/lib/forms/builtin";
import { entryValues } from "@/lib/forms/entry-values";
import { ALLIANCE_ROLE_KEY, allianceRoleFields, isRecorded } from "@/lib/forms/alliance-role";
import { formFieldMeta, hasRole } from "@/lib/forms/meta";
import type { Form, StatRole } from "@/lib/forms/types";

/**
 * All automatic-flagging thresholds in one place, per the spec. Every value
 * here is a placeholder — tune against real match data once there's
 * enough of it to see what "normal" actually looks like.
 *
 * P21: the per-counter "unrealistic" limits live on the schema's fields (`unrealisticAbove`), never here.
 */
export const FLAG_THRESHOLDS = {
  PLAUSIBLE_SINGLE_ROBOT_MAX_SCORE: 200,
  /** Heuristic for "a full scoring run" when paired with Disabled by FRC. */
  CONTRADICTORY_DISABLED_SCORE_MIN: 100,
  OUTLIER_STD_DEV_THRESHOLD: 3,
  OUTLIER_MIN_OTHER_ENTRIES: 4,
  LOW_ALLIANCE_ACCURACY_THRESHOLD: 0.5,
};

export type FlagContext = {
  /** Official match data, or null if it couldn't be loaded/found. */
  match: EventMatch | null;
  /** This entry's alliance roster on that match ([] if the team isn't on it). */
  allianceTeams: number[];
  officialAllianceScore: number | null;
  allianceAccuracy: AccuracyResult | null;
  /** Other non-excluded entries for this exact match (any team), excluding this entry. */
  sameMatchEntries: ScoutEntry[];
  /** Other non-excluded entries for this team within the event, excluding this entry. */
  sameTeamEntries: ScoutEntry[];
  /** P21: the form the entry was scouted with (its incident roles and counter limits). Defaults to the built-in form with the entry's `formId`. */
  form?: Form | null;
};

export type FlagRule = {
  id: string;
  title: string;
  explanation: string;
  evaluate: (entry: ScoutEntry, ctx: FlagContext) => boolean;
};

const T = FLAG_THRESHOLDS;

// --- schema-driven helpers (P21): rules read stat roles and field limits, never field keys ---------------------

const formOf = (e: ScoutEntry, ctx: FlagContext): Form | null => (ctx.form !== undefined ? ctx.form : getBuiltinForm(e.formId));

/** Is any field carrying `role` switched on for this entry? (False when the form has no such field.) */
function roleOn(e: ScoutEntry, ctx: FlagContext, role: StatRole): boolean {
  const form = formOf(e, ctx);
  if (!form) return false;
  const values = entryValues(e, form);
  return formFieldMeta(form).some((m) => hasRole(m.field, role) && values[m.field.key] === true);
}

/** Does any counter/number with an "unrealistic above" limit, in a phase `inPhase` accepts, exceed it? */
function counterAboveLimit(e: ScoutEntry, ctx: FlagContext, inPhase: (phase: string) => boolean): boolean {
  const form = formOf(e, ctx);
  if (!form) return false;
  const values = entryValues(e, form);
  return formFieldMeta(form).some((m) => {
    const limit = m.field.unrealisticAbove;
    const v = values[m.field.key];
    return limit !== undefined && inPhase(m.phase) && typeof v === "number" && v > limit;
  });
}

/** Score-based rules mean nothing for a form that doesn't score (every total would be 0). A form we can't find is treated as scoring, like every entry used to be. */
const scores = (e: ScoutEntry, ctx: FlagContext): boolean => e.scored !== false && formOf(e, ctx)?.scoringEnabled !== false;

/**
 * Did this entry skip an alliance objective (a role field with no value)? Its total then leaves that objective out, so a low or zero total says nothing about
 * the robot: the total-based rules below that would misfire on it stand down. An old entry (every value present) is unaffected.
 */
function skippedAllianceObjective(e: ScoutEntry, ctx: FlagContext): boolean {
  const form = formOf(e, ctx);
  if (!form) return false;
  const values = entryValues(e, form);
  return allianceRoleFields(form).some((f) => !isRecorded(values, f.key));
}

/** The alliance role an entry was scouted in, or "" (an old entry that recorded everything). */
const roleOf = (e: ScoutEntry, ctx: FlagContext): string => {
  const v = entryValues(e, formOf(e, ctx))[ALLIANCE_ROLE_KEY];
  return typeof v === "string" ? v : "";
};

export const FLAG_RULES: FlagRule[] = [
  {
    id: "zero-main-scoring",
    title: "Zero Main Scoring",
    explanation: "No auto/teleop/endgame scoring recorded.",
    evaluate: (e, ctx) => scores(e, ctx) && !roleOn(e, ctx, "neverStarted") && !roleOn(e, ctx, "died") && e.score.total === 0 && !skippedAllianceObjective(e, ctx),
  },
  {
    id: "unrealistic-auto-scoring",
    title: "Unrealistic Auto Scoring",
    explanation: "An autonomous counter is above its plausible limit.",
    evaluate: (e, ctx) => counterAboveLimit(e, ctx, (phase) => phase === "auto"),
  },
  {
    id: "unrealistic-teleop-scoring",
    title: "Unrealistic Teleop Scoring",
    explanation: "A teleop counter or the total score is above a plausible single-robot amount.",
    evaluate: (e, ctx) =>
      counterAboveLimit(e, ctx, (phase) => phase !== "auto" && phase !== "prematch") || (scores(e, ctx) && e.score.total > T.PLAUSIBLE_SINGLE_ROBOT_MAX_SCORE),
  },
  {
    id: "exceeds-alliance-score",
    title: "Exceeds Alliance Score",
    explanation: "This robot's calculated score is higher than its alliance's official score for the match.",
    evaluate: (e, ctx) => scores(e, ctx) && ctx.officialAllianceScore !== null && e.score.total > ctx.officialAllianceScore,
  },
  {
    id: "never-started-but-scored",
    title: "Never Started But Scored",
    explanation: "Never Started Match is checked but points were recorded.",
    evaluate: (e, ctx) => scores(e, ctx) && roleOn(e, ctx, "neverStarted") && e.score.total > 0,
  },
  {
    id: "contradictory-incidents",
    title: "Contradictory Incidents",
    explanation: "The checked incidents don't make sense together (e.g. never started but recovered from freeze).",
    evaluate: (e, ctx) =>
      (roleOn(e, ctx, "neverStarted") && roleOn(e, ctx, "recoveredFromFreeze")) ||
      (scores(e, ctx) && roleOn(e, ctx, "disabled") && e.score.total >= T.CONTRADICTORY_DISABLED_SCORE_MIN),
  },
  {
    id: "team-not-in-match",
    title: "Team Not In Match",
    explanation: "This team isn't one of the four teams on the match's official schedule.",
    evaluate: (e, ctx) => ctx.match !== null && ctx.allianceTeams.length === 0,
  },
  {
    id: "scout-logged-multiple-robots",
    title: "Scout Logged Multiple Robots",
    explanation: "This scout submitted entries for more than one robot in this match.",
    evaluate: (e, ctx) => ctx.sameMatchEntries.some((o) => o.scoutName === e.scoutName && o.teamNumber !== e.teamNumber),
  },
  {
    id: "duplicate-entry",
    title: "Duplicate Entry",
    explanation: "More than one entry exists for this team in this match. The oldest (first) entry is used; the later ones are left out of stats and the Analytics tables.",
    evaluate: (e, ctx) => ctx.sameMatchEntries.some((o) => o.teamNumber === e.teamNumber),
  },
  {
    id: "statistical-outlier",
    title: "Statistical Outlier",
    explanation: `This entry's total is more than ${T.OUTLIER_STD_DEV_THRESHOLD} standard deviations from this team's own average.`,
    evaluate: (e, ctx) => {
      if (!scores(e, ctx) || ctx.sameTeamEntries.length < T.OUTLIER_MIN_OTHER_ENTRIES) return false;
      // a Hive scout's total (20-point tips) and a Garden scout's (1-point shifts) are different scales: compare like with like
      const peers = ctx.sameTeamEntries.filter((o) => roleOf(o, ctx) === roleOf(e, ctx));
      if (peers.length < T.OUTLIER_MIN_OTHER_ENTRIES) return false;
      const totals = peers.map((o) => o.score.total);
      const mean = totals.reduce((a, b) => a + b, 0) / totals.length;
      const variance = totals.reduce((a, b) => a + (b - mean) ** 2, 0) / totals.length;
      const stdDev = Math.sqrt(variance);
      return stdDev > 0 && Math.abs(e.score.total - mean) > T.OUTLIER_STD_DEV_THRESHOLD * stdDev;
    },
  },
  {
    id: "low-alliance-accuracy",
    title: "Low Alliance Accuracy",
    explanation: `This match's alliance accuracy is below ${Math.round(T.LOW_ALLIANCE_ACCURACY_THRESHOLD * 100)}%.`,
    evaluate: (e, ctx) =>
      ctx.allianceAccuracy?.status === "complete" && (ctx.allianceAccuracy.value ?? 1) < T.LOW_ALLIANCE_ACCURACY_THRESHOLD,
  },
];

/**
 * By id, for every place that names a flag. Includes the T-099 re-scout flag, which is derived from the team's re-scout verdicts when entries are read
 * (lib/analytics/rescout-checks.ts), so it is not one of the rules that `evaluateAutoFlagRuleIds` runs per entry.
 */
export const FLAG_RULES_BY_ID: Record<string, FlagRule> = {
  ...Object.fromEntries(FLAG_RULES.map((r) => [r.id, r])),
  [RESCOUT_FLAG_ID]: { id: RESCOUT_FLAG_ID, title: RESCOUT_FLAG_TITLE, explanation: RESCOUT_FLAG_EXPLANATION, evaluate: () => false },
};

export function evaluateAutoFlagRuleIds(entry: ScoutEntry, ctx: FlagContext): string[] {
  return FLAG_RULES.filter((rule) => rule.evaluate(entry, ctx)).map((rule) => rule.id);
}
