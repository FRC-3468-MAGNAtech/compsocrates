import { normalizeEventKey } from "@/config/event";
import { normalizeCsMatchId } from "@/data/cs/match-id";
import { entryMatchId } from "@/lib/analytics/cs-docs";
import { withoutLaterDuplicates } from "@/lib/analytics/duplicates";
import { formatMatch } from "@/lib/analytics/game-schema";
import type { AllianceCheck } from "@/lib/analytics/rescout-checks";
import { buildMatchComparison, finishedRescouts } from "@/lib/analytics/rescout-compare";
import type { ProgramGamePlugins } from "@/lib/analytics/rescout-docs";
import type { Rescout } from "@/lib/analytics/rescouts";
import type { PracticeSession } from "@/lib/practice-sessions";
import type { RoleId } from "@/lib/roles";
import type { ScoutEntry } from "@/lib/scout-entries";
import { allianceObservations, computeAdjustedAccuracy } from "@/lib/scout-stats/adjusted-accuracy";
import { buildRealEventObservations, scopedRealEventEntries } from "@/lib/scout-stats/engine";
import { computeRealEventEstimates, computeTeamAveragePrior } from "@/lib/scout-stats/real-event-accuracy";

// T-377: the Scout Grade Estimator (Scout Accuracy > Real Event > Grade). An estimate out of 100 for one competition, with a reason per criterion, from
// data the page already has. Lenient by design (approved 2026-12-13): full points at a criterion's pass mark, in proportion below it but never under half,
// and full points when a criterion has no data. Matches the grader leaves out (for example a chaotic start) are left out of every accuracy criterion; they
// still count as forms for "Did the job". It changes nothing stored and nothing in scoring or accuracy. Pure, so it is unit tested.

export type GradeCriterionId = "job" | "high-accuracy" | "real-event" | "verification" | "growth" | "exemplar";

export const GRADE_CRITERIA: readonly { id: GradeCriterionId; label: string; short: string; points: number }[] = [
  { id: "job", label: "Did the job", short: "Job", points: 25 },
  { id: "high-accuracy", label: "75%+ entries", short: "75%+", points: 20 },
  { id: "real-event", label: "Real Event accuracy", short: "Real Event", points: 15 },
  { id: "verification", label: "Accuracy Verification", short: "Verification", points: 15 },
  { id: "growth", label: "Growth", short: "Growth", points: 10 },
  { id: "exemplar", label: "Close to the exemplar", short: "Exemplar", points: 15 },
];

/** The pass marks of the approved design. */
export const GRADE_PASS = {
  /** Forms at the event, as a share of the team's median per scout. */
  jobShareOfMedian: 0.5,
  /** Share of the scout's scored entries on alliances at or above `highAccuracy`. */
  highAccuracyShare: 0.4,
  highAccuracy: 0.75,
  /** The Real Event figure, percent. */
  realEventPercent: 60,
  /** Points the scout's accuracy may fall below the earlier event or practice. */
  growthAllowance: 5,
  /** Mean robot similarity to the re-scouts, percent. */
  exemplarPercent: 75,
  /** The least share of a criterion's points a graded scout keeps. */
  floor: 0.5,
} as const;

export type GradeCriterionResult = {
  id: GradeCriterionId;
  label: string;
  short: string;
  max: number;
  /** Points earned, one decimal. */
  points: number;
  state: "full" | "partial" | "no-data";
  reason: string;
};

export type ScoutGrade = {
  uid: string;
  name: string;
  /** Whole number out of 100; null when the scout has no forms at the event ("not graded"). */
  grade: number | null;
  criteria: GradeCriterionResult[];
};

export type GradeInput = {
  eventCode: string;
  scouts: readonly { uid: string; name: string }[];
  entries: readonly ScoutEntry[];
  sessions: readonly Pick<PracticeSession, "uid" | "kind" | "status" | "excluded" | "accuracy" | "finishedAt" | "csLive">[];
  /** The team's re-scout checks (`rescoutChecks`); undefined or empty when there are none. */
  checks?: ReadonlyMap<string, AllianceCheck>;
  /** Per scout uid, the similarity (percent) of each of their re-scouted robots in Accuracy Compare (`exemplarSimilarities`). */
  exemplar?: ReadonlyMap<string, readonly number[]>;
  /** Matches of this event left out of the grade, by `gradeMatchKey`. */
  leftOut?: ReadonlySet<string>;
};

/** Admins and Team Coaches only (the owner, 2026-12-13): unlike the re-scout flags, not Team Mentors. */
export function canSeeGrades(profile: { isAdmin: boolean; primaryRole: RoleId; secondaryRoles: RoleId[] } | null | undefined): boolean {
  if (!profile) return false;
  if (profile.isAdmin) return true;
  return [profile.primaryRole, ...(profile.secondaryRoles ?? [])].includes("team-coach");
}

const isRealEvent = (e: Pick<ScoutEntry, "source">) => e.source === "event" || e.source === "live";
const round1 = (n: number) => Math.round(n * 10) / 10;
const whole = (n: number) => Math.round(n);
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) : Number.NaN);
const sameEvent = (a: string, b: string) => normalizeEventKey(a) === normalizeEventKey(b);
const TYPE_ORDER = ["Practice", "Qualification", "Playoff"];

/** A match of the event, as the grade's "Leave out" picker names it. */
export const gradeMatchKey = (e: Pick<ScoutEntry, "matchType" | "matchNumber">): string => `${e.matchType}-${e.matchNumber}`;

/** The event's scouted matches, in match order, for the "Leave out" picker. */
export function gradeMatchOptions(entries: readonly ScoutEntry[], eventCode: string): { key: string; label: string }[] {
  const seen = new Map<string, ScoutEntry>();
  for (const e of entries) if (isRealEvent(e) && sameEvent(e.eventCode, eventCode) && !seen.has(gradeMatchKey(e))) seen.set(gradeMatchKey(e), e);
  const rank = (t: string) => (TYPE_ORDER.indexOf(t) === -1 ? TYPE_ORDER.length : TYPE_ORDER.indexOf(t));
  return [...seen.values()]
    .sort((a, b) => rank(a.matchType) - rank(b.matchType) || a.matchNumber - b.matchNumber)
    .map((e) => ({ key: gradeMatchKey(e), label: formatMatch(e) }));
}

/**
 * Per original scout uid, the similarity (100 - the line-by-line difference, percent) of each robot of theirs that was re-scouted at the event, exactly as
 * Accuracy Compare compares them. Every finished real-event re-scout counts, also one Accuracy Verification cannot confirm (T-099 rule 1).
 */
export function exemplarSimilarities(input: {
  entries: readonly ScoutEntry[];
  rescouts: readonly Rescout[];
  eventCode: string;
  allianceSize?: number;
  plugins?: ProgramGamePlugins;
  leftOut?: ReadonlySet<string>;
}): Map<string, number[]> {
  const { entries, rescouts, eventCode, allianceSize, plugins, leftOut } = input;
  const leftOutIds = new Set(entries.filter((e) => isRealEvent(e) && sameEvent(e.eventCode, eventCode) && leftOut?.has(gradeMatchKey(e))).map((e) => entryMatchId(e)));
  const out = new Map<string, number[]>();
  for (const group of finishedRescouts(rescouts, allianceSize)) {
    if (group.originalSessionId || !sameEvent(group.eventKey, eventCode) || leftOutIds.has(normalizeCsMatchId(group.matchKey))) continue;
    const comparison = buildMatchComparison({ entries, rescouts, eventKey: group.eventKey, matchKey: group.matchKey, alliance: group.alliance, plugins });
    for (const team of comparison.teams) {
      if (!team.original || !team.diff || !team.original.uid) continue;
      out.set(team.original.uid, [...(out.get(team.original.uid) ?? []), Math.max(0, 100 - team.diff.diffPercent)]);
    }
  }
  return out;
}

function median(xs: readonly number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Full points at or above the pass mark (ratio 1); in proportion below it, never under the floor. */
function scored(max: number, ratio: number): { points: number; state: "full" | "partial" } {
  if (ratio >= 1) return { points: max, state: "full" };
  return { points: round1(max * Math.max(GRADE_PASS.floor, ratio)), state: "partial" };
}

function criterion(id: GradeCriterionId, result: { points: number; state: GradeCriterionResult["state"] }, reason: string): GradeCriterionResult {
  const def = GRADE_CRITERIA.find((c) => c.id === id)!;
  return { id, label: def.label, short: def.short, max: def.points, points: result.points, state: result.state, reason };
}

function noData(id: GradeCriterionId, reason: string): GradeCriterionResult {
  const def = GRADE_CRITERIA.find((c) => c.id === id)!;
  return criterion(id, { points: def.points, state: "no-data" }, `${reason} Not counted against the scout.`);
}

/** The grades of the given scouts for one event, highest first (not graded last). */
export function estimateGrades(input: GradeInput): ScoutGrade[] {
  const { eventCode, scouts, entries, sessions, checks, exemplar } = input;
  const leftOut = input.leftOut ?? new Set<string>();
  const isLeftOut = (e: ScoutEntry) => sameEvent(e.eventCode, eventCode) && leftOut.has(gradeMatchKey(e));
  const kept = entries.filter((e) => !isLeftOut(e));
  const leftOutIds = new Set(entries.filter(isLeftOut).map((e) => e.id));

  // Did the job counts every form at the event, left-out matches included.
  const forms = withoutLaterDuplicates(entries).filter((e) => isRealEvent(e) && !e.excluded && sameEvent(e.eventCode, eventCode));
  const formsByUid = new Map<string, ScoutEntry[]>();
  for (const e of forms) formsByUid.set(e.uid, [...(formsByUid.get(e.uid) ?? []), e]);
  const teamMedian = formsByUid.size > 0 ? median([...formsByUid.values()].map((l) => l.length)) : 0;

  // The Real Event figures of the kept matches, the same way the table works them out: the Adjusted figure, else the estimate.
  const eventScored = scopedRealEventEntries(kept, null).filter((e) => sameEvent(e.eventCode, eventCode));
  const observations = buildRealEventObservations(eventScored, null);
  const estimates = computeRealEventEstimates(observations, "plain", computeTeamAveragePrior(observations), new Map());
  const adjusted = computeAdjustedAccuracy(allianceObservations(eventScored)).byScout;

  const scoredAll = scopedRealEventEntries(kept, null);
  const eventChecks = [...(checks?.values() ?? [])].filter((c) => c.sessionId === null && sameEvent(c.group.eventKey, eventCode) && !c.entryIds.some((id) => leftOutIds.has(id)));

  const grades = scouts.map((scout): ScoutGrade => {
    const own = formsByUid.get(scout.uid) ?? [];
    if (own.length === 0) return { uid: scout.uid, name: scout.name, grade: null, criteria: [] };

    const criteria: GradeCriterionResult[] = [];

    // Did the job
    const jobMark = teamMedian * GRADE_PASS.jobShareOfMedian;
    criteria.push(
      criterion("job", scored(25, jobMark > 0 ? own.length / jobMark : 1), `${own.length} form${own.length === 1 ? "" : "s"} at this event; the team's median is ${round1(teamMedian)} per scout (full points from ${round1(jobMark)}).`)
    );

    // 75%+ entries
    const ownScored = eventScored.filter((e) => e.uid === scout.uid);
    if (ownScored.length === 0) criteria.push(noData("high-accuracy", "No scored entries at this event."));
    else {
      const high = ownScored.filter((e) => (e.accuracy?.value ?? 0) >= GRADE_PASS.highAccuracy).length;
      const share = high / ownScored.length;
      criteria.push(
        criterion("high-accuracy", scored(20, share / GRADE_PASS.highAccuracyShare), `${high} of ${ownScored.length} scored entries (${whole(share * 100)}%) were on alliances at 75% accuracy or above (full points from 40%).`)
      );
    }

    // Real Event accuracy
    const adj = adjusted.get(scout.uid);
    const est = estimates.get(scout.uid);
    const figure = adj !== undefined ? { value: adj * 100, name: "Adjusted Real Event accuracy" } : est !== undefined && est !== null ? { value: est * 100, name: "Real Event accuracy" } : null;
    if (figure === null) criteria.push(noData("real-event", "No Real Event accuracy at this event."));
    else criteria.push(criterion("real-event", scored(15, figure.value / GRADE_PASS.realEventPercent), `${figure.name} ${whole(figure.value)}% (full points from 60%).`));

    // Accuracy Verification
    const mine = eventChecks.filter((c) => c.scoutIds.includes(scout.uid));
    const passed = mine.filter((c) => c.verdict.status === "passed").length;
    const failed = mine.filter((c) => c.verdict.status === "failed").length;
    const unconfirmed = mine.filter((c) => c.verdict.status === "unconfirmed");
    const lessAccurate = unconfirmed.filter((c) => c.verdict.accurate === false).length;
    const notCompared = unconfirmed.length - lessAccurate;
    if (passed + failed === 0)
      criteria.push(
        noData(
          "verification",
          unconfirmed.length === 0
            ? "No re-scout check at this event includes this scout."
            : [
                lessAccurate > 0 ? `${lessAccurate} re-scout check${lessAccurate === 1 ? " is" : "s are"} not confirmed because the re-scout was less accurate than the live scouting.` : "",
                notCompared > 0 ? `${notCompared} re-scout check${notCompared === 1 ? " is" : "s are"} not confirmed because the robot scores could not be compared.` : "",
              ]
                .filter(Boolean)
                .join(" ")
        )
      );
    else
      criteria.push(
        criterion("verification", scored(15, failed === 0 ? 1 : passed / failed), `${passed} re-scout check${passed === 1 ? "" : "s"} passed and ${failed} failed (full points when no more fail than pass).`)
      );

    // Growth: against the latest earlier event, otherwise practice before the event
    const start = Math.min(...own.map((e) => time(e.submittedAt)).filter(Number.isFinite));
    const current = ownScored.length > 0 ? mean(ownScored.map((e) => (e.accuracy!.value as number) * 100)) : null;
    let earlier: { value: number; where: string } | null = null;
    if (Number.isFinite(start)) {
      const byEvent = new Map<string, ScoutEntry[]>();
      for (const e of scoredAll) if (e.uid === scout.uid && !sameEvent(e.eventCode, eventCode)) byEvent.set(e.eventCode, [...(byEvent.get(e.eventCode) ?? []), e]);
      let latest: { code: string; end: number; list: ScoutEntry[] } | null = null;
      for (const [code, list] of byEvent) {
        const end = Math.max(...list.map((e) => time(e.submittedAt)).filter(Number.isFinite));
        if (end < start && (!latest || end > latest.end)) latest = { code, end, list };
      }
      if (latest) earlier = { value: mean(latest.list.map((e) => (e.accuracy!.value as number) * 100)), where: `at ${latest.code}` };
      else {
        const practice = sessions.filter(
          (s) => s.uid === scout.uid && s.kind === "solo" && !s.csLive && s.status === "completed" && !s.excluded && typeof s.accuracy === "number" && time(s.finishedAt) < start
        );
        if (practice.length > 0) earlier = { value: mean(practice.map((s) => s.accuracy as number)), where: `in ${practice.length} practice session${practice.length === 1 ? "" : "s"} before the event` };
      }
    }
    if (current === null) criteria.push(noData("growth", "No scored entries at this event to compare."));
    else if (earlier === null) criteria.push(noData("growth", "No earlier event or practice to compare with."));
    else {
      const mark = earlier.value - GRADE_PASS.growthAllowance;
      criteria.push(
        criterion("growth", scored(10, mark > 0 ? current / mark : 1), `${whole(current)}% at this event against ${whole(earlier.value)}% ${earlier.where} (full points from ${whole(Math.max(0, mark))}%).`)
      );
    }

    // Close to the exemplar: the scout's robots against the re-scouts, as Accuracy Compare compares them
    const similarities = exemplar?.get(scout.uid) ?? [];
    if (similarities.length === 0) criteria.push(noData("exemplar", "No re-scouted robot of this scout at this event."));
    else {
      const sim = mean(similarities);
      criteria.push(
        criterion(
          "exemplar",
          scored(15, sim / GRADE_PASS.exemplarPercent),
          `${similarities.length} re-scouted robot${similarities.length === 1 ? "" : "s"}, ${round1(100 - sim)}% different from the re-scout in Accuracy Compare (full points up to 25%).`
        )
      );
    }

    return { uid: scout.uid, name: scout.name, grade: whole(criteria.reduce((sum, c) => sum + c.points, 0)), criteria };
  });

  return grades.sort((a, b) => (b.grade ?? -1) - (a.grade ?? -1) || a.name.localeCompare(b.name));
}
