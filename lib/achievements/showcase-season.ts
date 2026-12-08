import { upcomingGameId } from "@/lib/analytics/event-defaults";

// T-234: the Best Scout season. Best Scout resets the day after a season's World Championship ends (the program config's `championshipEnds`). From then it counts the NEXT
// season's game, plus practice on older games an admin marks as related (the settings' `relatedGames`), counted only from the reset. Any other older game does not count:
// scouts who already know an old game could otherwise practice it all year. Pure logic: the caller passes the program's games, its config and the time.

/** A game the program knows (a season id, its name and the API season year it is played in). */
export type SeasonGame = { id: string; name: string; apiSeason: number };
/** A game named in config without a scouting setup (an upcoming one has no form or matches yet). */
export type OtherGame = { apiSeason: number; name: string; upcoming?: boolean };
export type ChampionshipEnd = { apiSeason: number; date: string };

export type BestScoutSeason = {
  /** The game Best Scout ranks (a season id). Recommendations and the recorded winner are keyed by it. */
  seasonId: string;
  name: string;
  /** When the season started (the day after the last Championship that ended, 00:00 UTC), or null when no end date has passed (no date cut-off). */
  startsAt: number | null;
  /** False while the game has no scouting setup yet (announced later): only related games can count so far. */
  scoutable: boolean;
};

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** 00:00 UTC on the day after `date` (`YYYY-MM-DD`), or null for a malformed date. */
export function dayAfter(date: string): number | null {
  if (!DATE.test(date)) return null;
  const t = Date.parse(`${date}T00:00:00Z`);
  return Number.isFinite(t) ? t + DAY_MS : null;
}

/** A game's display name: one of the program's games, else a config-only game (matched by its id), else the id in capitals. */
export function bestScoutGameName(seasonId: string, games: readonly SeasonGame[], otherGames: readonly OtherGame[] = []): string {
  return games.find((g) => g.id === seasonId)?.name ?? otherGames.find((g) => upcomingGameId(g.name) === seasonId)?.name ?? seasonId.toUpperCase();
}

/**
 * The season Best Scout ranks at `now`: the game of the API season after the last Championship that has ended. No end date has passed (or nothing is known about the
 * next season): the program's current game (`fallbackSeasonId`), with the last reset date still applied when there is one.
 */
export function bestScoutSeason(input: {
  games: readonly SeasonGame[];
  otherGames?: readonly OtherGame[];
  championshipEnds?: readonly ChampionshipEnd[];
  fallbackSeasonId: string;
  now: number;
}): BestScoutSeason {
  const others = input.otherGames ?? [];
  const ended = (input.championshipEnds ?? [])
    .map((e) => ({ apiSeason: e.apiSeason, startsAt: dayAfter(e.date) }))
    .filter((e): e is { apiSeason: number; startsAt: number } => e.startsAt !== null && e.startsAt <= input.now)
    .sort((a, b) => b.apiSeason - a.apiSeason)[0];
  const fallback = (startsAt: number | null): BestScoutSeason => ({
    seasonId: input.fallbackSeasonId,
    name: bestScoutGameName(input.fallbackSeasonId, input.games, others),
    startsAt,
    scoutable: input.games.some((g) => g.id === input.fallbackSeasonId),
  });
  if (!ended) return fallback(null);
  const next = ended.apiSeason + 1;
  const game = input.games.find((g) => g.apiSeason === next);
  if (game) return { seasonId: game.id, name: game.name, startsAt: ended.startsAt, scoutable: true };
  const other = others.find((g) => g.apiSeason === next);
  if (other) return { seasonId: upcomingGameId(other.name), name: other.name, startsAt: ended.startsAt, scoutable: false };
  return fallback(ended.startsAt);
}

/** The sentence the Best Scout panels show about what counts this season. */
export function bestScoutSeasonNote(season: BestScoutSeason): string {
  if (season.startsAt === null) return `${season.name} only.`;
  const since = new Date(season.startsAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
  if (!season.scoutable) return `${season.name} season (since ${since}). ${season.name} has no scouting yet, so only practice on older games an admin marks as related counts so far.`;
  return `${season.name} season only (since ${since}), plus practice on any older games an admin marks as related.`;
}

/**
 * Whether one entry or practice session counts toward Best Scout: dated on or after the season's start (when it has one), and either for the season's game or a practice
 * item for a related game. Real-event work counts the season's game only. An item whose game is unknown, or with no readable date once there is a start, never counts.
 */
export function countsForBestScout(
  item: { gameId: string | null | undefined; at: string | null | undefined; practice: boolean },
  season: Pick<BestScoutSeason, "seasonId" | "startsAt">,
  relatedGames: readonly string[] = []
): boolean {
  if (!item.gameId) return false;
  if (season.startsAt !== null) {
    const t = item.at ? Date.parse(item.at) : Number.NaN;
    if (!Number.isFinite(t) || t < season.startsAt) return false;
  }
  if (item.gameId === season.seasonId) return true;
  return item.practice && relatedGames.includes(item.gameId);
}
