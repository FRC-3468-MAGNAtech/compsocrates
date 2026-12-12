import type { EventMatch } from "@/lib/events/types";
import type { AccuracyResult, ScoutEntry } from "@/lib/scout-entries";
import { computeAllianceAccuracy as computeAccuracy } from "@/lib/accuracy/engine";
import { olderFirst } from "@/lib/analytics/duplicates";
import { ALLIANCE_ROLE_KEY, allianceRoleFields, isRecorded } from "@/lib/forms/alliance-role";
import { entryValues } from "@/lib/forms/entry-values";
import { calculateScore, fieldPoints } from "@/lib/forms/scoring";
import type { Form, FormValues } from "@/lib/forms/types";

/** The parts of a form the alliance-objective rule needs. */
export type AllianceScoringForm = Pick<Form, "sections" | "scoringEnabled" | "scoring" | "keyAliases">;

/**
 * T-354 (owner, 2026-12-12): what the ALLIANCE scores (the fields of a form's alliance roles, such as an alliance objective or an end state) counts once per alliance. A scout
 * with no role (no assignment role and the match not on the Match List) records every alliance field, so two entries can both carry them; summing the robots
 * then counted those points twice. For every alliance-role field recorded by more than one entry, one entry keeps it (the entry scouted in that role, else
 * the highest points, ties to the oldest: the Match breakdown objectives' rule) and the field's points come off the others. Pure; with no form, or a form
 * without roles, the stored totals are returned unchanged.
 */
export function allianceRobotScores(entries: readonly Pick<ScoutEntry, "id" | "submittedAt" | "score" | "values">[], form?: AllianceScoringForm | null): number[] {
  const totals = entries.map((e) => e.score.total);
  const roleFields = form ? allianceRoleFields(form) : [];
  if (!form || roleFields.length === 0 || entries.length < 2) return totals;
  const values = entries.map((e) => entryValues(e, form));
  const dropped = entries.map(() => new Set<string>());
  for (const field of roleFields) {
    const holders = entries.map((_, i) => i).filter((i) => isRecorded(values[i], field.key));
    if (holders.length < 2) continue;
    const own = holders.filter((i) => values[i][ALLIANCE_ROLE_KEY] === field.allianceRole);
    const pool = own.length > 0 ? own : holders;
    const keeper = pool.reduce((best, i) => {
      const d = fieldPoints(field, values[i][field.key]) - fieldPoints(field, values[best][field.key]);
      return d > 0 || (d === 0 && olderFirst(entries[i], entries[best]) < 0) ? i : best;
    });
    for (const i of holders) if (i !== keeper) dropped[i].add(field.key);
  }
  return totals.map((total, i) => {
    if (dropped[i].size === 0) return total;
    const kept: FormValues = Object.fromEntries(Object.entries(values[i]).filter(([k]) => !dropped[i].has(k)));
    return total - (calculateScore(form, values[i]).total - calculateScore(form, kept).total);
  });
}

/** T-349 (owner, 2026-12-12): a robot scouted more than once in the match counts with its oldest (first) entry; the later ones are set aside (`lib/analytics/duplicates.ts`). */
function oldestEntryForTeam(entries: readonly ScoutEntry[], teamNumber: number): ScoutEntry | null {
  const candidates = entries.filter((e) => e.teamNumber === teamNumber && !e.excluded);
  if (candidates.length === 0) return null;
  return candidates.reduce((oldest, e) => (olderFirst(e, oldest) < 0 ? e : oldest));
}

/**
 * Match-Analytics-specific wrapper around the shared engine
 * (lib/accuracy/engine.ts, P3): resolves which entries belong to this
 * alliance and layers Analytics' own "needs-robots"/"awaiting-results"
 * states on top — concepts the generic engine doesn't have, since it just
 * takes raw scores and has no notion of "is a robot's entry missing yet."
 * The underlying math (and this function's own signature/0-1 `value`
 * scale) is unchanged from before the refactor; the engine itself returns a 0-100 scale instead.
 *
 * Needs every alliance robot scouted (all of `allianceTeams`: 3 for FRC) and an
 * official score before a number can be produced at all.
 */
export function computeAllianceAccuracy(
  allianceTeams: number[],
  officialScore: number | null,
  penaltyPoints: number | null,
  matchEntries: readonly ScoutEntry[],
  /** T-354: the form the entries were scouted with, so alliance objectives count once (see `allianceRobotScores`). */
  form?: AllianceScoringForm | null
): AccuracyResult {
  const robotEntries = allianceTeams.map((team) => oldestEntryForTeam(matchEntries, team));
  if (allianceTeams.length === 0 || robotEntries.some((e) => e === null)) {
    return { status: "needs-robots", value: null, scoutedTotal: null, penaltyPoints: null, officialScore };
  }
  if (officialScore === null) {
    return { status: "awaiting-results", value: null, scoutedTotal: null, penaltyPoints: penaltyPoints ?? null, officialScore: null };
  }

  const resolvedPenalty = penaltyPoints ?? 0;
  const { accuracy, scoutedTotal } = computeAccuracy({
    robotScores: allianceRobotScores(robotEntries as ScoutEntry[], form),
    penaltyPoints: resolvedPenalty,
    officialScore,
  });

  return { status: "complete", value: accuracy / 100, scoutedTotal, penaltyPoints: resolvedPenalty, officialScore };
}

/** Which alliance (and its official score/penalty) a team belongs to on a given match. */
export function allianceForTeam(match: EventMatch, teamNumber: number): "red" | "blue" | null {
  if (match.redTeams.includes(teamNumber)) return "red";
  if (match.blueTeams.includes(teamNumber)) return "blue";
  return null;
}
