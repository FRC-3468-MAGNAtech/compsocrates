import type { MatchType } from "@/lib/events/types";

/**
 * FIRST's FTC API numbers matches inconsistently depending on tournament level: for Qualification, `matchNumber` (1, 2, 3, ...) is the unique
 * sequential id and `series` is always 0. For Playoff it's inverted: `series` (1, 2, 3, ...) is the match slot shown in the description
 * ("...Match 7") and `matchNumber` is the game within that series (1 for a bracket match).
 *
 * T-360 (2026-12-12): the Finals are the LAST series and are best of 3, so its games are `matchNumber` 1, 2, 3 of one series. Numbering by series
 * alone gave all three games one number: their scores overwrote each other as each game posted, and scouts' entries for games 2 and 3 counted as
 * duplicates of game 1. Each game of the last series now gets its own number: game 1 keeps the series number (so entries already recorded for it
 * still match), games 2 and 3 take the next numbers, which no other series uses because it is the last. Any other series keeps its number (a
 * replayed bracket match stays one match, its latest result used, as before).
 */
export type RawNumbered = { matchNumber: number; series?: number | null };

/** The highest playoff series among the given schedule and result rows (0 when there is none). */
export function lastSeries(rows: readonly RawNumbered[]): number {
  return rows.reduce((max, r) => (typeof r.series === "number" && r.series > max ? r.series : max), 0);
}

/** The one "which match is this" number for a row, whatever its level. `finalSeries` is `lastSeries` over the level's schedule and results. */
export function sequenceNumber(type: MatchType, raw: RawNumbered, finalSeries: number): number {
  if (type !== "Playoff") return raw.matchNumber;
  const series = raw.series ?? null;
  if (series === null || series <= 0) return raw.matchNumber;
  if (series === finalSeries && raw.matchNumber > 1) return series + raw.matchNumber - 1;
  return series;
}
