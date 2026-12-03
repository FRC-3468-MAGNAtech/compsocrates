import { GAME_DEFINITIONS, GAME_ID_LIST, type ConfigGameId } from "@/config/games";
import { FTC_GAME_DEFINITIONS, FTC_GAME_ID_LIST, type FtcGameId } from "@/config/games/ftc";
import type { MetricDef, MetricValue } from "./metrics";

// T-044: one "best practice accuracy" metric per game and per practice mode (Trial, Competitive). They are generated from the game registries, so a
// new game adds its two metrics (and, through builtins.ts, its two achievements) without an edit here. A program offers the metrics of ITS games only:
// `PRACTICE_METRIC_IDS_BY_PROGRAM` feeds `ProgramConfig.achievementMetrics`. Pure: no React, no Firebase.

export const PRACTICE_MODES = ["trial", "competitive"] as const;
export type PracticeMode = (typeof PRACTICE_MODES)[number];

const MODE_LABEL: Record<PracticeMode, string> = { trial: "Trial", competitive: "Competitive" };

export type PracticeGameId = ConfigGameId | FtcGameId;
export type PracticeMetricId = `best-accuracy-${Lowercase<PracticeGameId>}-${PracticeMode}`;

export type PracticeMetricSpec = {
  id: PracticeMetricId;
  /** The season id the sessions of this game carry (`reefscape`, `charged_up`). */
  seasonId: string;
  mode: PracticeMode;
  gameLabel: string;
  def: MetricDef;
};

const specsFor = (games: readonly { id: PracticeGameId; label: string }[]): PracticeMetricSpec[] =>
  games.flatMap((game) =>
    PRACTICE_MODES.map((mode) => {
      const seasonId = game.id.toLowerCase();
      const id = `best-accuracy-${seasonId}-${mode}` as PracticeMetricId;
      const def: MetricDef = {
        id: id as MetricDef["id"],
        label: `Best ${game.label} ${MODE_LABEL[mode]} practice accuracy`,
        unit: "%",
        help: `Your best ${MODE_LABEL[mode]} practice session in ${game.label}, rounded to a whole percent (excluded sessions do not count).`,
        category: "Practice Scouting",
        seasonScope: false,
        usesSamples: false,
      };
      return { id, seasonId, mode, gameLabel: game.label, def };
    }),
  );

const FRC_SPECS = specsFor(GAME_ID_LIST.map((id) => ({ id, label: GAME_DEFINITIONS[id].label })));
const FTC_SPECS = specsFor(FTC_GAME_ID_LIST.map((id) => ({ id, label: FTC_GAME_DEFINITIONS[id].label })));

/** Every practice metric, the default program's games first (newest first) and then the FTC games. */
export const PRACTICE_METRIC_SPECS: readonly PracticeMetricSpec[] = [...FRC_SPECS, ...FTC_SPECS];
export const PRACTICE_METRIC_IDS: readonly PracticeMetricId[] = PRACTICE_METRIC_SPECS.map((s) => s.id);

/** The practice metric ids of each program's own games, for `ProgramConfig.achievementMetrics`. */
export const PRACTICE_METRIC_IDS_BY_PROGRAM = {
  frc: FRC_SPECS.map((s) => s.id),
  ftc: FTC_SPECS.map((s) => s.id),
} as const;

/** A stored `seasonId` or `game` string ("charged_up", "CHARGED UP", "Charged-Up") in the registry's form. */
export const normalizeSeasonId = (raw: unknown): string => (typeof raw === "string" ? raw.trim().toLowerCase().replace(/[\s-]+/g, "_") : "");

/** The achievement id for a practice metric (`best-accuracy-charged_up-trial` -> `practice-perfect-charged-up-trial`). */
export const practiceAchievementId = (spec: PracticeMetricSpec): string => `practice-perfect-${spec.seasonId.replace(/_/g, "-")}-${spec.mode}`;

export type PracticeSessionFact = { seasonId: string; mode: "trial" | "competitive" | null; excluded: boolean; accuracy: number | null };

/**
 * The measurement of every practice metric from a person's completed solo sessions (the caller passes the ones the profile already counts). A session
 * counts when it is in that game and mode, is not excluded, and has an accuracy; the value is the best one rounded to a whole percent (the same
 * rounding as the other accuracy metrics), or null with no such session (never a 0 for "nothing yet"). `samples` is how many sessions qualified.
 */
export function practiceMetricFacts(sessions: readonly PracticeSessionFact[]): Partial<Record<PracticeMetricId, { all: MetricValue; season: null }>> {
  const facts: Partial<Record<PracticeMetricId, { all: MetricValue; season: null }>> = {};
  for (const spec of PRACTICE_METRIC_SPECS) {
    const accuracies = sessions
      .filter((s) => s.mode === spec.mode && !s.excluded && s.accuracy !== null && normalizeSeasonId(s.seasonId) === spec.seasonId)
      .map((s) => s.accuracy as number);
    facts[spec.id] = { all: { value: accuracies.length > 0 ? Math.round(Math.max(...accuracies)) : null, samples: accuracies.length }, season: null };
  }
  return facts;
}
