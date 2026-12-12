import { CURRENT_GAME_ID, PREDICTION } from "@/config/games";
import { withoutLaterDuplicates } from "@/lib/analytics/duplicates";
import type { OfficialMatch } from "@/lib/analytics/match-breakdown";
import { MATCH_TYPE_PREFIX, matchSortValue } from "@/lib/analytics/game-schema";
import { docsForGame } from "@/lib/analytics/cs-docs";
import { entryPredictionDoc, type ProgramGamePlugins } from "@/lib/analytics/rescout-docs";
import { DEFAULT_PREDICTION_SHAPE } from "@/lib/games/common";
import { getGamePlugin } from "@/lib/games/registry";
import type { ConfidenceTier, CsDoc, FullGamePlugin, GameId, PredictionShape, PredictionSource, TacticalPrediction } from "@/lib/games/types";
import type { ScoutEntry } from "@/lib/scout-entries";

// Pure model behind Match Prediction (CS app/analytics/match-prediction + predictionEngine.ts). The calculation itself is the
// game plugin's `predict`; this module picks the history it runs on and shapes the schedule it is shown against.

export const PREDICTION_SOURCES: ReadonlyArray<{ value: PredictionSource; label: string }> = [
  { value: "official", label: "Official Event Data" },
  { value: "practice", label: "Practice Scouted Data" },
  { value: "combined", label: "Combined Hybrid" },
];

export const CONFIDENCE_TIERS: readonly ConfidenceTier[] = PREDICTION.confidenceTiers;
export const DEFAULT_CONFIDENCE_TIER: ConfidenceTier = PREDICTION.defaultConfidenceTier;

export const isPredictionSource = (v: string): v is PredictionSource => PREDICTION_SOURCES.some((s) => s.value === v);

export type PredictionHistory = {
  docs: CsDoc[];
  /** Entries left out: other games, and games whose documents cannot be rebuilt (read-only games). */
  skipped: number;
};

/**
 * The game predictions are for: the default program's current game, or, for a program that supplies its own game plugins (`ProgramData.games.plugins`), the one
 * whose id is the program's default season (the id lower-cased), else its first. Never the Game filter.
 */
export function predictionGame(programPlugins: ProgramGamePlugins = [], defaultSeasonId?: string): { id: string; label: string } {
  if (programPlugins.length === 0) return { id: CURRENT_GAME_ID, label: getGamePlugin(CURRENT_GAME_ID).label };
  const plugin = programPlugins.find((p) => p.id.toLowerCase() === defaultSeasonId) ?? programPlugins[0];
  return { id: plugin.id, label: plugin.label };
}

const pluginFor = (gameId: string, programPlugins: ProgramGamePlugins): FullGamePlugin<string> =>
  programPlugins.find((p) => p.id === gameId) ?? (getGamePlugin(gameId as GameId) as FullGamePlugin<string>);

/** What the page shows for the game (start, role, success label, alliance objectives). */
export const predictionShapeFor = (gameId: string, programPlugins: ProgramGamePlugins = []): PredictionShape => pluginFor(gameId, programPlugins).predictionShape ?? DEFAULT_PREDICTION_SHAPE;

/**
 * The scouting history predictions run on: every entry of the game the prediction is for (all events, official and practice, as
 * CS reads the whole `scouting` history), minus entries excluded from stats. The source filter is applied by the plugin.
 * `programPlugins`: a program with its own games (the default program passes none): an entry belongs when the plugin of its form is the game's.
 */
export function predictionHistory(entries: readonly ScoutEntry[], gameId: string = CURRENT_GAME_ID, programPlugins: ProgramGamePlugins = []): PredictionHistory {
  // T-349: a robot scouted twice in a match counts once, with its oldest entry
  const kept = withoutLaterDuplicates(entries).filter((e) => !e.excluded);
  if (programPlugins.length === 0) {
    const { items, skipped } = docsForGame(kept, gameId as GameId);
    return { docs: items.map((i) => i.doc), skipped };
  }
  const docs: CsDoc[] = [];
  let skipped = 0;
  for (const entry of kept) {
    const found = entryPredictionDoc(entry, programPlugins);
    if (found && found.plugin.id === gameId) docs.push(found.doc);
    else skipped += 1;
  }
  return { docs, skipped };
}

/** One prediction per team number, by the game plugin. */
export function predictTeams(
  teams: Iterable<string>,
  docs: readonly CsDoc[],
  source: PredictionSource,
  tier: ConfidenceTier,
  gameId: string = CURRENT_GAME_ID,
  programPlugins: ProgramGamePlugins = []
): Map<string, TacticalPrediction> {
  const plugin = pluginFor(gameId, programPlugins);
  const out = new Map<string, TacticalPrediction>();
  for (const team of teams) out.set(team, plugin.predict(team, docs, source, tier));
  return out;
}

/** The page's intro list of what a robot row shows, only the columns the game has: "predicted starting position, role, climb probability and estimated points". */
export function predictionFactsSentence(shape: PredictionShape): string {
  const success = shape.successLabel === null ? null : shape.successLabel === DEFAULT_PREDICTION_SHAPE.successLabel ? "climb probability" : `${shape.successLabel.replace(/\s*%$/, "").toLowerCase()} probability`;
  const parts = [shape.startingPosition ? "predicted starting position" : null, shape.role ? "role" : null, success, "estimated points"].filter((p): p is string => p !== null);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
}

export type AllianceObjective ={ id: string; label: string; /** Mean of the alliance's teams that have a figure; null when none has. */ points: number | null; /** Teams with a figure. */ teams: number };

/**
 * One line per alliance objective of the game: the mean over the alliance's teams of each team's own mean (so a two-robot alliance does not count an objective
 * twice). A team that never recorded the objective has no figure and does not pull the mean down.
 */
export function allianceObjectives(teams: readonly string[], predictions: ReadonlyMap<string, TacticalPrediction>, shape: PredictionShape): AllianceObjective[] {
  return shape.objectives.map(({ id, label }) => {
    const figures = teams.map((t) => predictions.get(t)?.objectives?.[id]).filter((v): v is number => typeof v === "number");
    return { id, label, points: figures.length ? Math.round((figures.reduce((s, v) => s + v, 0) / figures.length) * 10) / 10 : null, teams: figures.length };
  });
}

export type ScheduleMatch = {
  key: string;
  /** "Qualification 12". */
  title: string;
  red: string[];
  blue: string[];
};

const TYPE_TITLE = { Practice: "Practice", Qualification: "Qualification", Playoff: "Playoff" } as const;

/** The schedule in play order (practice, qualification, playoff), with the team numbers of each alliance as strings. */
export function scheduleMatches(matches: readonly OfficialMatch[]): ScheduleMatch[] {
  return [...matches]
    .sort((a, b) => matchSortValue(a) - matchSortValue(b) || a.eventCode.localeCompare(b.eventCode))
    .map((m) => ({
      key: `${m.eventCode}|${m.matchType}|${m.matchNumber}`,
      title: `${TYPE_TITLE[m.matchType]} ${m.matchNumber}`,
      red: m.red.teams.map(String),
      blue: m.blue.teams.map(String),
    }));
}

export const teamsInSchedule = (matches: readonly ScheduleMatch[]): Set<string> => new Set(matches.flatMap((m) => [...m.red, ...m.blue]));

/** "P3" style short label, kept for screen-reader text where the title is too long. */
export const matchShortLabel = (m: Pick<OfficialMatch, "matchType" | "matchNumber">): string => `${MATCH_TYPE_PREFIX[m.matchType]}${m.matchNumber}`;
