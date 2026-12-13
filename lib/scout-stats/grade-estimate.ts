import { normalizeEventKey } from "@/config/event";
import type { AllianceCheck } from "@/lib/analytics/rescout-checks";
import { withoutLaterDuplicates } from "@/lib/analytics/duplicates";
import type { PracticeSession } from "@/lib/practice-sessions";
import type { RoleId } from "@/lib/roles";
import type { ScoutEntry } from "@/lib/scout-entries";
import { scopedRealEventEntries } from "@/lib/scout-stats/engine";

// T-377: the Scout Grade Estimator (Scout Accuracy > Real Event > Grade). An estimate out of 100 for one competition, with a reason per criterion, from
// data the page already has. Lenient by design (approved 2026-12-13): full points at a criterion's pass mark, in proportion below it but never under half,
// and full points when a criterion has no data. It changes nothing stored and nothing in scoring or accuracy. Pure, so it is unit tested.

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
  /** The Real Event estimate, percent. */
  realEventPercent: 60,
  /** Points the scout's accuracy may fall below the earlier event or practice. */
  growthAllowance: 5,
  /** Mean robot similarity to the re-scouts, percent. */
  exemplarPercent: 75,
  /** The least share of a criterion's points a graded scout keeps. */
  floor: 0.5,
  /**
   * Points added to every graded scout's total, capped at 100 (the owner, 2026-12-13, after the first grades: the scouts at 95 and 94 deserve 100, the one at
   * 91 does not). 94 and above become 100; 91 becomes 97.
   */
  allowance: 6,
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
  /** Whole number out of 100 (the criteria's points plus the allowance, capped at 100); null when the scout has no forms at the event ("not graded"). */
  grade: number | null;
  /** The criteria's points before the allowance, one decimal; null when not graded. */
  points: number | null;
  criteria: GradeCriterionResult[];
};

export type GradeScout = {
  uid: string;
  name: string;
  /** The Real Event estimate for the event, 0-100 (the Adjusted figure when there is one), or null. */
  estimate: number | null;
};

export type GradeInput = {
  eventCode: string;
  scouts: readonly GradeScout[];
  entries: readonly ScoutEntry[];
  sessions: readonly Pick<PracticeSession, "uid" | "kind" | "status" | "excluded" | "accuracy" | "finishedAt" | "csLive">[];
  /** The team's re-scout checks (`rescoutChecks`); undefined or empty when there are none. */
  checks?: ReadonlyMap<string, AllianceCheck>;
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

const sameEvent = (a: string, b: string) => normalizeEventKey(a) === normalizeEventKey(b);

/** The grades of the given scouts for one event, highest first (not graded last). */
export function estimateGrades(input: GradeInput): ScoutGrade[] {
  const { eventCode, scouts, entries, sessions, checks } = input;
  const forms = withoutLaterDuplicates(entries).filter((e) => isRealEvent(e) && !e.excluded && sameEvent(e.eventCode, eventCode));
  const formsByUid = new Map<string, ScoutEntry[]>();
  for (const e of forms) formsByUid.set(e.uid, [...(formsByUid.get(e.uid) ?? []), e]);
  const teamMedian = formsByUid.size > 0 ? median([...formsByUid.values()].map((l) => l.length)) : 0;

  const scoredAll = scopedRealEventEntries([...entries], null);
  const eventChecks = [...(checks?.values() ?? [])].filter((c) => c.sessionId === null && sameEvent(c.group.eventKey, eventCode));

  const grades = scouts.map((scout): ScoutGrade => {
    const own = formsByUid.get(scout.uid) ?? [];
    const notGraded = (): ScoutGrade => ({ uid: scout.uid, name: scout.name, grade: null, points: null, criteria: [] });
    if (own.length === 0) return notGraded();

    const criteria: GradeCriterionResult[] = [];

    // Did the job
    const jobMark = teamMedian * GRADE_PASS.jobShareOfMedian;
    criteria.push(
      criterion("job", scored(25, jobMark > 0 ? own.length / jobMark : 1), `${own.length} form${own.length === 1 ? "" : "s"} at this event; the team's median is ${round1(teamMedian)} per scout (full points from ${round1(jobMark)}).`)
    );

    // 75%+ entries
    const ownScored = scoredAll.filter((e) => e.uid === scout.uid && sameEvent(e.eventCode, eventCode));
    if (ownScored.length === 0) criteria.push(noData("high-accuracy", "No scored entries at this event yet."));
    else {
      const high = ownScored.filter((e) => (e.accuracy?.value ?? 0) >= GRADE_PASS.highAccuracy).length;
      const share = high / ownScored.length;
      criteria.push(
        criterion("high-accuracy", scored(20, share / GRADE_PASS.highAccuracyShare), `${high} of ${ownScored.length} scored entries (${whole(share * 100)}%) were on alliances at 75% accuracy or above (full points from 40%).`)
      );
    }

    // Real Event accuracy
    if (scout.estimate === null) criteria.push(noData("real-event", "No Real Event estimate for this event."));
    else criteria.push(criterion("real-event", scored(15, scout.estimate / GRADE_PASS.realEventPercent), `Real Event estimate ${whole(scout.estimate)}% (full points from 60%).`));

    // Accuracy Verification
    const mine = eventChecks.filter((c) => c.scoutIds.includes(scout.uid));
    const passed = mine.filter((c) => c.verdict.status === "passed").length;
    const failed = mine.filter((c) => c.verdict.status === "failed").length;
    if (passed + failed === 0) criteria.push(noData("verification", "No re-scout check at this event includes this scout."));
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

    // Close to the exemplar: the scout's robots against the re-scouts (Accuracy Compare)
    const similarities = eventChecks.flatMap((c) => c.verdict.robots.filter((r) => r.scoutId === scout.uid && r.similarity !== null).map((r) => r.similarity as number));
    if (similarities.length === 0) criteria.push(noData("exemplar", "No re-scouted robot of this scout at this event."));
    else {
      const sim = mean(similarities);
      criteria.push(
        criterion("exemplar", scored(15, sim / GRADE_PASS.exemplarPercent), `${similarities.length} re-scouted robot${similarities.length === 1 ? "" : "s"}, on average ${whole(sim)}% similar to the re-scout (full points from 75%).`)
      );
    }

    const points = round1(criteria.reduce((sum, c) => sum + c.points, 0));
    return { uid: scout.uid, name: scout.name, grade: Math.min(100, whole(points + GRADE_PASS.allowance)), points, criteria };
  });

  return grades.sort((a, b) => (b.grade ?? -1) - (a.grade ?? -1) || a.name.localeCompare(b.name));
}
