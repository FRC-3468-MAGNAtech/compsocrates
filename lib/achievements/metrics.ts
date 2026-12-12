// Session 8: the METRICS an achievement can measure. Every metric is something the app already computes for one person from data the
// profile page already loads (team-wide reads, client-side filter). Pure: no React, no Firebase. A definition names a metric by id
// and a threshold; nothing here evaluates an expression.

import { PRACTICE_METRIC_IDS, PRACTICE_METRIC_SPECS, type PracticeMetricId } from "./practice-game-metrics";

/** The metrics every program shares. */
export const BASE_METRIC_IDS = [
  "practice-sessions",
  "longest-streak",
  "events-attended",
  "scout-entries",
  "best-accuracy",
  "average-accuracy",
  "excellent-categories",
  "perfect-entries",
  "perfect-trial-streak",
] as const;
export type BaseMetricId = (typeof BASE_METRIC_IDS)[number];

/** The shared metrics, then one best-accuracy metric per game and practice mode (T-044; a program offers only its own games' ones). */
export const METRIC_IDS: readonly (BaseMetricId | PracticeMetricId)[] = [...BASE_METRIC_IDS, ...PRACTICE_METRIC_IDS];
export type MetricId = BaseMetricId | PracticeMetricId;

export type MetricCategory = "Practice" | "Practice Scouting" | "Accuracy" | "Events and scouting";

export type MetricDef = {
  id: MetricId;
  label: string;
  /** Plural unit shown next to a number ("sessions", "%"). */
  unit: string;
  /** One line for the editor's metric picker. */
  help: string;
  category: MetricCategory;
  /** Can the metric be limited to the program's current season? (Practice sessions carry no season, so they cannot.) */
  seasonScope: boolean;
  /** Is the value an average over samples, so "minimum samples" applies? */
  usesSamples: boolean;
};

const BASE_METRICS: Record<BaseMetricId, MetricDef> = {
  "practice-sessions": { id: "practice-sessions", label: "Practice sessions completed", unit: "sessions", help: "Solo practice sessions you finished (Trial and Competitive).", category: "Practice", seasonScope: false, usesSamples: false },
  "longest-streak": { id: "longest-streak", label: "Longest practice streak", unit: "days", help: "Your longest run of days with a practice session.", category: "Practice", seasonScope: false, usesSamples: false },
  "events-attended": { id: "events-attended", label: "Events attended", unit: "events", help: "Events where a published assignment (matches, pit scouting or team strategy) names you, or where an admin listed you as attending.", category: "Events and scouting", seasonScope: true, usesSamples: false },
  "scout-entries": { id: "scout-entries", label: "Matches scouted", unit: "matches", help: "Event and live scouting entries you submitted (practice and excluded entries do not count).", category: "Events and scouting", seasonScope: true, usesSamples: false },
  "best-accuracy": { id: "best-accuracy", label: "Best practice accuracy", unit: "%", help: "Your best single practice session, rounded to a whole percent.", category: "Accuracy", seasonScope: false, usesSamples: false },
  "average-accuracy": { id: "average-accuracy", label: "Average practice accuracy", unit: "%", help: "Your average over practice sessions that have an accuracy (a session with none is skipped, never counted as 0).", category: "Accuracy", seasonScope: false, usesSamples: true },
  "excellent-categories": { id: "excellent-categories", label: "Categories at Excellent status", unit: "categories", help: "How many of Trial, Competitive and Real Event are at Excellent accuracy status.", category: "Accuracy", seasonScope: false, usesSamples: false },
  "perfect-entries": { id: "perfect-entries", label: "Entries scouted at 100%", unit: "entries", help: "Event or live entries with a complete accuracy of 100%.", category: "Accuracy", seasonScope: false, usesSamples: false },
  "perfect-trial-streak": { id: "perfect-trial-streak", label: "Longest 100% Trial streak", unit: "days", help: "Your longest run of days in a row with a Trial practice session at 100% accuracy, in any game (excluded sessions do not count).", category: "Accuracy", seasonScope: false, usesSamples: false },
};

export const METRICS: Record<MetricId, MetricDef> = {
  ...BASE_METRICS,
  ...(Object.fromEntries(PRACTICE_METRIC_SPECS.map((s) => [s.id, s.def])) as Record<PracticeMetricId, MetricDef>),
};

export const isMetricId =(v: unknown): v is MetricId => typeof v === "string" && Object.hasOwn(METRICS, v);

/** One measurement. `value` is null when there is nothing to measure yet (never 0 for "no data"); `samples` is how many things it was measured over. */
export type MetricValue = { value: number | null; samples: number };

/** What the engine reads: per metric, the all-time value and (when the program and metric support it) the current-season value. */
export type AchievementFacts = Partial<Record<MetricId, { all: MetricValue; season: MetricValue | null }>>;

/** The metrics a program offers (its config: `achievementMetrics`, "all" or a list). Unknown ids are ignored. */
export function metricsForProgram(allowed: "all" | readonly string[] | undefined): MetricId[] {
  if (allowed === undefined || allowed === "all") return [...METRIC_IDS];
  return METRIC_IDS.filter((id) => allowed.includes(id));
}
