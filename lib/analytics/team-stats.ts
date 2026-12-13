import { rankWithTies } from "@/lib/accuracy/engine";
import { formatMatch, matchSortValue } from "@/lib/analytics/game-schema";
import type { AnalyticsEntry } from "@/lib/analytics/entries";
import type { ScoutEntry } from "@/lib/scout-entries";
import type { MatchType } from "@/lib/events/types";
import type { Form } from "@/lib/forms/types";
import { elementOf, formFieldMeta, hasRole, type FieldMeta } from "@/lib/forms/meta";
import { entryValues } from "@/lib/forms/entry-values";
import { isRecorded } from "@/lib/forms/alliance-role";
import { fieldPoints } from "@/lib/forms/scoring";
import { tallyTotal } from "@/lib/forms/values";
import { entryShares, teamShares, type PartnersOf, type ShareSpec, type TeamShare } from "@/lib/analytics/alliance-share";

// Pure team statistics for Team Profile, Team Averages and Rankings (P10).
// Everything is driven by the form schema (P2, schema v2 in P21), never by a game's field
// names, so a new season's schema needs no changes here.

/** Entries a team is trending on: this many of the most recent are compared against the overall average. */
export const TREND_RECENT_COUNT = 3;
/** Teams scouted fewer than this many times are flagged "low sample". */
export const DEFAULT_MIN_ENTRIES = 2;

export type FieldStat = {
  key: string;
  label: string;
  type: "toggle" | "counter" | "checkbox" | "number" | "rating";
  /** The schema section this field sits in (`autonomous`, `teleop`, ...) and its sub-group label, if any. */
  sectionId: string;
  groupLabel: string | null;
  /** Counters, numbers and ratings: mean and highest value. Null for toggles/checkboxes. */
  avg: number | null;
  high: number | null;
  /** Toggles/checkboxes: the share of entries (0-100) where it was on. Null for counters. */
  rate: number | null;
  /** Mean points this field contributed per entry — null for fields that don't score. */
  avgPoints: number | null;
  /**
   * An alliance objective (Hive, Flower, Garden): only one scout per alliance records it, so this is NOT the team's own: it is read from the alliances the
   * team has played on, over `recorded` entries (those that recorded it), and `avg`/`high`/`rate`/`avgPoints` divide by that count, not by every entry.
   */
  allianceStat?: boolean;
  /** Entries that recorded this field (alliance stats only; the others are asked of every entry). */
  recorded?: number;
  /** T-357, a robot's share row: its mean share as a percent (0-100) of the alliance's mean value in the same matches. */
  shareOfAlliance?: number;
};

export type ElementStat = {
  element: string;
  /** Mean points per entry from this game element, across every phase. */
  avgPoints: number;
  /** Fraction (0-1) of the team's mean score that comes from this element. */
  share: number;
};

export type TrendDirection = "up" | "down" | "flat";
export type Trend = {
  /** Null when there aren't enough entries to compare recent against overall. */
  direction: TrendDirection | null;
  /** Recent average minus overall average (points). */
  delta: number;
  recentAvg: number | null;
  recentCount: number;
};

export type MatchScouted = {
  entryId: string;
  eventCode: string;
  matchType: MatchType;
  matchNumber: number;
  /** "Q12", "P3", "F2". */
  label: string;
  auto: number;
  teleop: number;
  endgame: number;
  total: number;
  /** Whole-alliance accuracy for this match (0-100), or null if it couldn't be computed. */
  accuracy: number | null;
  scoutName: string;
  comments: string;
  submittedAt: string;
  sessionId: string | null;
};

export type TeamStats = {
  teamNumber: number;
  teamName: string | null;
  /** "Times scouted". */
  entryCount: number;
  matchesScouted: MatchScouted[];
  avgTotal: number;
  medianTotal: number;
  highTotal: number;
  lowTotal: number;
  /** Sample standard deviation of total score (0 with a single entry). */
  stdDev: number;
  /** 0-100, higher = steadier: 100 minus the coefficient of variation (stdDev / avgTotal) as a percent, floored at 0. */
  consistency: number;
  avgAuto: number;
  avgTeleop: number;
  avgEndgame: number;
  fieldStats: Record<string, FieldStat>;
  /** Share (0-100) of entries with each General checkbox on, keyed by field key. */
  incidentRates: Record<string, number>;
  /**
   * P11: share (0-100) of entries with NONE of the schema's `reliability`
   * incidents (died, never started, ...). Null when the schema flags no
   * reliability fields or there are no entries. Built per entry — not from the
   * per-field rates — so one match with two incidents counts once.
   */
  reliability: number | null;
  elementBreakdown: ElementStat[];
  /** Mean alliance accuracy (0-100) over the entries that have one; null if none do. */
  avgAccuracy: number | null;
  /**
   * T-357: the robot's share (0-100) of the alliance objectives' points in the matches where a share could be worked out (its share points over the
   * alliances' points). Null when the game has no alliance objectives or no share was found.
   */
  allianceShare: number | null;
  /** T-373: each alliance objective element as this robot's share (Team Breakdown's cards); empty without alliance objectives or robot scores. */
  objectives: ObjectiveStat[];
  trend: Trend;
};

// --- helpers -------------------------------------------------------------

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => (xs.length === 0 ? 0 : sum(xs) / xs.length);

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function sampleStdDev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(sum(xs.map((x) => (x - m) ** 2)) / (xs.length - 1));
}

/** 100 minus the coefficient of variation, clamped to 0-100. A steady zero-scorer reads 100; any spread around a zero mean reads 0. */
export function consistencyOf(avg: number, stdDev: number): number {
  if (avg <= 0) return stdDev === 0 ? 100 : 0;
  return Math.max(0, Math.min(100, 100 - (stdDev / avg) * 100));
}

/** Every value field in the schema with where it sits, the phase its points roll into and its points (see lib/forms/meta.ts) — the iteration order Team Profile renders in. */
export function schemaFieldMeta(schema: Pick<Form, "sections">): FieldMeta[] {
  return formFieldMeta(schema);
}

// --- robot score (T-357) ------------------------------------------------

/** One entry's score as this robot's own: its own points plus its share of each alliance objective (see `robotScores`). Rounded to 0.1. */
export type RobotScore = {
  auto: number;
  teleop: number;
  endgame: number;
  total: number;
  /** Points of the alliance objectives this robot was given a share of, and the alliances' points for those same objectives (for the "% of alliance"). */
  sharePoints: number;
  alliancePoints: number;
  /** T-373: the same per objective field that has a share: this robot's points and its alliance's points. */
  byField: Record<string, { sharePoints: number; alliancePoints: number }>;
};

/**
 * T-373: one alliance objective (a game element such as Hive, Flower or Garden) as this robot's share, over the matches where a share was worked out:
 * its mean points, and its mean percent of the alliance's (from the element's main scoring fields, such as the tips, when it has any). Null: no such match.
 */
export type ObjectiveStat = {
  element: string;
  /** What the percent is of: the main scoring fields' label ("Tip Hive") when the element has some, else the element's points ("Flower points"). */
  basis: string;
  avgPoints: number | null;
  avgPercent: number | null;
  matches: number;
};

const round1 = (x: number) => Math.round(x * 10) / 10;

/**
 * T-357: a robot score per entry. An entry's stored score holds the alliance objectives (Hive, Flower, Garden) only when its scout held that alliance role, so a
 * team's average would depend on which job its scouts were given. Here an entry's alliance-objective points are taken out and the robot's share of each
 * objective's points put in (`entryShares`: split by what each robot put in when the field names it with `shareBy`, otherwise evenly; split evenly when
 * nothing is known of who put what). A counted objective without a share (its alliance not known, a partner not scouted and no event rate) adds nothing. Only
 * counted objectives are split; any other alliance field keeps the recorded points. Pure; a game without alliance objectives gets an empty map (use the score).
 */
export function robotScores(entries: readonly ScoutEntry[], schema: Form, partnersOf: PartnersOf = () => null): Map<string, RobotScore> {
  const out = new Map<string, RobotScore>();
  const objectives = schemaFieldMeta(schema).filter((m) => m.field.allianceRole !== undefined && m.scored && (m.field.type === "counter" || m.field.type === "number"));
  if (objectives.length === 0 || entries.length === 0) return out;
  const named = new Map(shareSpecs(schema).map((s) => [s.key, s]));
  const specs: ShareSpec[] = objectives.map((m) => named.get(m.field.key) ?? { key: m.field.key, contribution: () => 1 });
  const withValues = entries.map((e) => ({ ...e, sessionId: e.sessionId ?? null, values: entryValues(e, schema) }));
  const shares = entryShares(withValues, specs, partnersOf, { evenSplit: true });

  for (const e of withValues) {
    const phase: Record<string, number> = { auto: e.score.auto, teleop: e.score.teleop, endgame: e.score.endgame };
    const other = e.score.total - (e.score.auto + e.score.teleop + e.score.endgame);
    const own = shares.get(e.id) ?? {};
    let sharePoints = 0;
    let alliancePoints = 0;
    const byField: RobotScore["byField"] = {};
    for (const m of objectives) {
      const recorded = isRecorded(e.values, m.field.key) ? fieldPoints(m.field, e.values[m.field.key]) : 0;
      const s = own[m.field.key];
      const shareP = s ? fieldPoints(m.field, s.share) : 0;
      if (s) {
        const allianceP = fieldPoints(m.field, s.allianceValue);
        sharePoints += shareP;
        alliancePoints += allianceP;
        byField[m.field.key] = { sharePoints: shareP, alliancePoints: allianceP };
      }
      if (m.phase in phase) phase[m.phase] += shareP - recorded;
    }
    const auto = round1(Math.max(0, phase.auto));
    const teleop = round1(Math.max(0, phase.teleop));
    const endgame = round1(Math.max(0, phase.endgame));
    out.set(e.id, { auto, teleop, endgame, total: round1(auto + teleop + endgame + other), sharePoints, alliancePoints, byField });
  }
  return out;
}

// --- buildTeamStats ------------------------------------------------------

/**
 * Stats for ONE team from its entries. The caller passes only the entries a
 * page may use (already excluded/accuracy filtered — see
 * `selectAnalyticsEntries`); this function never filters. `teamNumber`
 * defaults to the first entry's, and is required to build an empty result.
 */
export function buildTeamStats(
  entries: AnalyticsEntry[],
  schema: Form,
  options: { teamNumber?: number; teamName?: string | null; shares?: Record<string, TeamShare>; robotScores?: ReadonlyMap<string, RobotScore> } = {}
): TeamStats {
  const teamNumber = options.teamNumber ?? entries[0]?.teamNumber ?? 0;
  const n = entries.length;
  // T-357: every team figure reads the robot score when there is one (games with alliance objectives), else the entry's stored score
  const scoreOf = (e: AnalyticsEntry): { auto: number; teleop: number; endgame: number; total: number } => options.robotScores?.get(e.id) ?? e.score;
  const totals = entries.map((e) => scoreOf(e).total);
  const avgTotal = mean(totals);
  const stdDev = sampleStdDev(totals);

  const meta = schemaFieldMeta(schema);
  // An entry's values under this schema's keys, whichever shape it was stored in (pre-v2 `fields`, or `values`, with key aliases applied).
  const rawValue = (entry: AnalyticsEntry, key: string): unknown => entryValues(entry, schema)[key];
  const numberValue = (entry: AnalyticsEntry, key: string): number => {
    const v = rawValue(entry, key);
    return typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : 0;
  };

  const fieldStats: Record<string, FieldStat> = {};
  const incidentRates: Record<string, number> = {};
  const elementPoints = new Map<string, number>();

  for (const m of meta) {
    const { field } = m;
    if (m.scored && (field.type === "select" || field.type === "radio")) {
      // Choice fields have no per-field row, but what they score still belongs to their element.
      const points = mean(entries.map((e) => fieldPoints(field, rawValue(e, field.key))));
      elementPoints.set(elementOf(m), (elementPoints.get(elementOf(m)) ?? 0) + points);
      continue;
    }
    // T-290: what a robot did by itself (a tally list's total, a field map's placements): a count row, no points of its own
    if (field.type === "tallyList" || field.type === "fieldMap") {
      const counts = entries.map((e) => {
        const values = entryValues(e, schema);
        if (field.type === "tallyList") return tallyTotal(values, field);
        const v = values[field.key];
        return Array.isArray(v) ? v.reduce((s: number, x) => s + (typeof x === "number" && Number.isFinite(x) ? x : 0), 0) : 0;
      });
      fieldStats[field.key] = { key: field.key, label: field.label, type: "counter", sectionId: m.sectionId, groupLabel: m.groupLabel, avg: mean(counts), high: n === 0 ? 0 : Math.max(...counts), rate: null, avgPoints: null };
      continue;
    }
    if (field.type !== "toggle" && field.type !== "counter" && field.type !== "checkbox" && field.type !== "number" && field.type !== "rating") continue;

    // an alliance-role field averages over the entries that recorded it (absent is "not asked", not 0)
    const alliance = field.allianceRole !== undefined;
    // an optional answer (an old entry has none: unknown, not "no") is averaged over the entries that have it, like an alliance field, without the alliance label
    const partial = alliance || field.optionalAnswer === true;
    const pool = partial ? entries.filter((e) => isRecorded(entryValues(e, schema), field.key)) : entries;
    const np = pool.length;
    const base = { key: field.key, label: field.label, type: field.type, sectionId: m.sectionId, groupLabel: m.groupLabel, ...(alliance ? { allianceStat: true, recorded: np } : partial ? { recorded: np } : {}) };
    const scored = !!m.points;

    if (field.type === "number" || field.type === "rating") {
      const values = pool.map((e) => numberValue(e, field.key));
      const avg = mean(values);
      fieldStats[field.key] = {
        ...base,
        avg,
        high: np === 0 ? 0 : Math.max(...values),
        rate: null,
        avgPoints: m.scored ? mean(pool.map((e) => fieldPoints(field, rawValue(e, field.key)))) : null,
      };
    } else if (field.type === "counter") {
      const tallies = pool.map((e) => numberValue(e, field.key));
      const avg = mean(tallies);
      fieldStats[field.key] = {
        ...base,
        avg,
        high: np === 0 ? 0 : Math.max(...tallies),
        rate: null,
        avgPoints: scored ? avg * m.points! : null,
      };
    } else {
      const on = pool.filter((e) => rawValue(e, field.key) === true).length;
      const rate = np === 0 ? 0 : (on / np) * 100;
      fieldStats[field.key] = { ...base, avg: null, high: null, rate, avgPoints: scored ? (rate / 100) * m.points! : null };
      if (field.type === "checkbox") incidentRates[field.key] = rate;
    }

    // T-290: an alliance objective split between the robots: this robot's share sits beside the alliance stat, and its points (not the alliance's) are the team's
    const share = field.shareBy && alliance ? options.shares?.[field.key] : undefined;
    if (share && field.type === "counter") {
      fieldStats[`${field.key}__share`] = {
        key: `${field.key}__share`,
        label: `${field.label} (this robot's share)`,
        type: "counter",
        sectionId: m.sectionId,
        groupLabel: m.groupLabel,
        avg: share.avg,
        high: share.high,
        rate: null,
        avgPoints: scored ? share.avg * m.points! : null,
        recorded: share.matches,
        ...(share.allianceAvg > 0 ? { shareOfAlliance: Math.min(100, (share.avg / share.allianceAvg) * 100) } : {}),
      };
    }

    const points = (share ? fieldStats[`${field.key}__share`]?.avgPoints : undefined) ?? fieldStats[field.key].avgPoints;
    if (points !== null) {
      const element = elementOf(m);
      elementPoints.set(element, (elementPoints.get(element) ?? 0) + points);
    }
  }

  const reliabilityKeys = meta.filter((m) => hasRole(m.field, "reliability")).map((m) => m.field.key);
  const reliability =
    reliabilityKeys.length === 0 || n === 0
      ? null
      : (entries.filter((e) => reliabilityKeys.every((k) => rawValue(e, k) !== true)).length / n) * 100;

  const pointsTotal = sum([...elementPoints.values()]);
  const elementBreakdown: ElementStat[] = [...elementPoints.entries()]
    .map(([element, avgPoints]) => ({ element, avgPoints, share: pointsTotal > 0 ? avgPoints / pointsTotal : 0 }))
    .sort((a, b) => b.avgPoints - a.avgPoints || a.element.localeCompare(b.element));

  const matchesScouted: MatchScouted[] = entries
    .map((e) => ({
      entryId: e.id,
      eventCode: e.eventCode,
      matchType: e.matchType,
      matchNumber: e.matchNumber,
      label: formatMatch(e),
      auto: scoreOf(e).auto,
      teleop: scoreOf(e).teleop,
      endgame: scoreOf(e).endgame,
      total: scoreOf(e).total,
      accuracy: e.allianceAccuracy,
      scoutName: e.scoutName,
      comments: e.comments,
      submittedAt: e.submittedAt,
      sessionId: e.sessionId,
    }))
    .sort((a, b) => matchSortValue(a) - matchSortValue(b) || a.eventCode.localeCompare(b.eventCode) || a.submittedAt.localeCompare(b.submittedAt));

  const accuracies = entries.map((e) => e.allianceAccuracy).filter((a): a is number => a !== null);
  const robot = options.robotScores ? entries.map((e) => options.robotScores!.get(e.id)).filter((r): r is RobotScore => !!r && r.alliancePoints > 0) : [];
  const allianceShare = robot.length === 0 ? null : (sum(robot.map((r) => r.sharePoints)) / sum(robot.map((r) => r.alliancePoints))) * 100;

  return {
    teamNumber,
    teamName: options.teamName ?? null,
    entryCount: n,
    matchesScouted,
    avgTotal,
    medianTotal: median(totals),
    highTotal: n === 0 ? 0 : Math.max(...totals),
    lowTotal: n === 0 ? 0 : Math.min(...totals),
    stdDev,
    consistency: consistencyOf(avgTotal, stdDev),
    avgAuto: mean(entries.map((e) => scoreOf(e).auto)),
    avgTeleop: mean(entries.map((e) => scoreOf(e).teleop)),
    avgEndgame: mean(entries.map((e) => scoreOf(e).endgame)),
    fieldStats,
    incidentRates,
    reliability,
    elementBreakdown,
    avgAccuracy: accuracies.length === 0 ? null : mean(accuracies),
    allianceShare,
    objectives: objectiveStats(meta, entries, options.robotScores),
    trend: computeTrend(entries, avgTotal, scoreOf),
  };
}

/** T-373: the alliance objective fields grouped by element (their analytics category), in schema order, each as this robot's share (see `ObjectiveStat`). */
function objectiveStats(meta: FieldMeta[], entries: AnalyticsEntry[], robot: ReadonlyMap<string, RobotScore> | undefined): ObjectiveStat[] {
  if (!robot) return [];
  const byElement = new Map<string, FieldMeta[]>();
  for (const m of meta) {
    if (m.field.allianceRole === undefined || !m.scored || (m.field.type !== "counter" && m.field.type !== "number")) continue;
    const element = m.field.analytics?.category ?? elementOf(m);
    byElement.set(element, [...(byElement.get(element) ?? []), m]);
  }
  return [...byElement.entries()].map(([element, fields]) => {
    const main = fields.some((m) => hasRole(m.field, "primaryScoring")) ? fields.filter((m) => hasRole(m.field, "primaryScoring")) : fields;
    const points: number[] = [];
    const percents: number[] = [];
    for (const e of entries) {
      const r = robot.get(e.id);
      if (!r) continue;
      const got = fields.filter((m) => r.byField[m.field.key]);
      if (got.length === 0) continue;
      points.push(sum(got.map((m) => r.byField[m.field.key].sharePoints)));
      const mainGot = main.filter((m) => r.byField[m.field.key]);
      const alliance = sum(mainGot.map((m) => r.byField[m.field.key].alliancePoints));
      if (alliance > 0) percents.push(Math.min(100, (sum(mainGot.map((m) => r.byField[m.field.key].sharePoints)) / alliance) * 100));
    }
    const basis = main.length < fields.length ? [...new Set(main.map((m) => m.field.label))].join(" and ") : `${element} points`;
    return { element, basis, avgPoints: points.length > 0 ? mean(points) : null, avgPercent: percents.length > 0 ? mean(percents) : null, matches: points.length };
  });
}

/** Recent entries (by submission time) against the overall average; needs at least one entry older than the recent window to mean anything. */
function computeTrend(entries: AnalyticsEntry[], overallAvg: number, scoreOf: (e: AnalyticsEntry) => { total: number } = (e) => e.score): Trend {
  if (entries.length <= TREND_RECENT_COUNT) return { direction: null, delta: 0, recentAvg: null, recentCount: 0 };
  const recent = [...entries].sort((a, b) => a.submittedAt.localeCompare(b.submittedAt)).slice(-TREND_RECENT_COUNT);
  const recentAvg = mean(recent.map((e) => scoreOf(e).total));
  const delta = recentAvg - overallAvg;
  // Within 5% of the overall average (and at least a point) is noise, not a trend.
  const threshold = Math.max(1, Math.abs(overallAvg) * 0.05);
  const direction: TrendDirection = delta > threshold ? "up" : delta < -threshold ? "down" : "flat";
  return { direction, delta, recentAvg, recentCount: recent.length };
}

/** T-290: the split alliance objectives of a form (fields with `shareBy`), each robot's contribution read from its own entry. */
export function shareSpecs(schema: Pick<Form, "sections">): ShareSpec[] {
  const fields = schema.sections.flatMap((s) => s.fields);
  return fields.flatMap((f) => {
    const by = f.shareBy ? fields.find((x) => x.key === f.shareBy) : undefined;
    if (!f.allianceRole || !by) return [];
    const contribution = (values: Record<string, unknown>): number | null => {
      if (!(by.key in values)) return null;
      if (by.type === "tallyList") return tallyTotal(values, by);
      // T-357: a field map (what a robot placed in each flower) counts every placement
      if (by.type === "fieldMap") {
        const v = values[by.key];
        return Array.isArray(v) ? v.reduce((s: number, x) => s + (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0), 0) : null;
      }
      const v = Number(values[by.key]);
      return Number.isFinite(v) ? v : null;
    };
    return [{ key: f.key, contribution }];
  });
}

/**
 * One `TeamStats` per team in `entries`, ordered by team number. `teamNames` fills in `teamName`. `partnersOf` (the official schedule) lets live entries
 * find their alliance for the split objectives; practice sessions are their own alliance. T-357: every figure uses the robot score (`robot`, worked out
 * from the same entries unless the caller already has it).
 */
export function buildAllTeamStats(
  entries: AnalyticsEntry[],
  schema: Form,
  teamNames: ReadonlyMap<number, string> = new Map(),
  partnersOf: PartnersOf = () => null,
  robot: ReadonlyMap<string, RobotScore> = robotScores(entries, schema, partnersOf)
): TeamStats[] {
  const specs = shareSpecs(schema);
  const shares = specs.length > 0 ? teamShares(entries.map((e) => ({ ...e, sessionId: e.sessionId ?? null, values: entryValues(e, schema) })), specs, partnersOf) : new Map<number, Record<string, TeamShare>>();
  const byTeam = new Map<number, AnalyticsEntry[]>();
  for (const e of entries) {
    const list = byTeam.get(e.teamNumber);
    if (list) list.push(e);
    else byTeam.set(e.teamNumber, [e]);
  }
  return [...byTeam.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([teamNumber, list]) => buildTeamStats(list, schema, { teamNumber, teamName: teamNames.get(teamNumber) ?? null, shares: shares.get(teamNumber), robotScores: robot }));
}

// --- ranking -------------------------------------------------------------

export type RankMetric = "avgTotal" | "avgAuto" | "avgTeleop" | "avgEndgame" | "highTotal" | "consistency";

export const RANK_METRICS: { id: RankMetric; label: string }[] = [
  { id: "avgTotal", label: "Avg. total" },
  { id: "avgAuto", label: "Avg. auto" },
  { id: "avgTeleop", label: "Avg. teleop" },
  { id: "avgEndgame", label: "Avg. endgame" },
  { id: "highTotal", label: "High score" },
  { id: "consistency", label: "Consistency" },
];

export function metricValue(stats: TeamStats, metric: RankMetric): number {
  return stats[metric];
}

/** True when a team has been scouted fewer than `minEntries` times. */
export function lowSample(stats: Pick<TeamStats, "entryCount">, minEntries: number = DEFAULT_MIN_ENTRIES): boolean {
  return stats.entryCount < minEntries;
}

export type RankedTeam = {
  stats: TeamStats;
  /** 1, 2, 2, 4 (ties share a rank). Null for low-sample teams — they're listed but not ranked. */
  rank: number | null;
  value: number;
  lowSample: boolean;
};

/**
 * Ranks teams by `metric` (higher is better) with `rankWithTies`. Teams below
 * `minEntries` are still returned — flagged, unranked, and sorted after every
 * ranked team (best value first) — so a lucky one-match team can't top the
 * list. Tied teams are ordered by team number so the order is deterministic.
 */
export function rankTeams(teamStats: TeamStats[], metric: RankMetric, minEntries: number = DEFAULT_MIN_ENTRIES): RankedTeam[] {
  // Rank on 2-decimal values so float noise in a sum can't split a genuine tie.
  const value = (s: TeamStats) => Math.round(metricValue(s, metric) * 100) / 100;
  const ordered = [...teamStats].sort((a, b) => value(b) - value(a) || a.teamNumber - b.teamNumber);

  return rankWithTies(ordered, (s) => (lowSample(s, minEntries) ? null : value(s))).map(({ item, rank }) => ({
    stats: item,
    rank,
    value: metricValue(item, metric),
    lowSample: lowSample(item, minEntries),
  }));
}
