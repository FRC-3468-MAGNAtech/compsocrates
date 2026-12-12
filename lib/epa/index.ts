import { ALLIANCE_SIZE } from "@/config/alliance";
import type { OfficialMatch } from "@/lib/analytics/match-breakdown";

// O. EPA — an "expected points added" rating computed from an event's OFFICIAL
// qualification scores alone (P12). It
// is deliberately independent of our scouting data: the Pick List shows it
// beside the scouted columns as a cross-check. Pure, no I/O.

export type EpaAlliance = {
  teams: number[];
  /** The alliance's score with the penalty points it was awarded already removed (see `epaMatchesFromOfficial`). */
  score: number;
};

/**
 * One played match, red and blue. `elimination` marks a playoff match: it counts with weight `ELIMINATION_WEIGHT` and does not raise
 * a team's match count (so it never lowers the learning rate), as Statbotics does.
 */
export type EpaMatch = { red: EpaAlliance; blue: EpaAlliance; elimination?: boolean };

/** Statbotics counts an elimination match as one third of a qualification match (T-007, EPA plan step 5). */
export const ELIMINATION_WEIGHT = 1 / 3;

export type EpaResult = {
  /** Team number → rating (points the team is estimated to add to an alliance). Only teams that played at least one match. */
  epa: Map<number, number>;
  /** Team number → matches the rating is built from. */
  matchesPlayed: Map<number, number>;
};

/** One forward pass, as Statbotics does (T-007, EPA plan step 3). `passes` above 1 replays the schedule and is kept only for comparison in tests. */
export const DEFAULT_EPA_PASSES = 1;

/**
 * The configured alliance size (FRC: 3): the fallback prior divisor when no alliance
 * has teams. `computeEpa` itself divides by each alliance's actual team count, so 2-team
 * data still works under a 3-robot configuration.
 */
export const DEFAULT_ALLIANCE_SIZE = ALLIANCE_SIZE;

/**
 * The Statbotics learning rate (its public code, years after 2015): `2/3 * clamp(0.5 - 0.2/6 * (N - 6), 0.3, 0.5)` where N is how many matches the
 * team has already played. 0.333 up to 6 matches, falling to 0.2 by 12, then fixed at 0.2.
 */
export function learningRate(matchesAlreadyPlayed: number): number {
  return (2 / 3) * Math.min(0.5, Math.max(0.3, 0.5 - (0.2 / 6) * (matchesAlreadyPlayed - 6)));
}

/**
 * Online rating update over `matches` **in the order given** (chronological), the same core update as Statbotics:
 *
 * - every team starts at (average alliance score) / (alliance size) of the event;
 * - for each alliance in each match, `predicted` = the sum of its teams'
 *   ratings *before* this match, `error = actual - predicted`, and each team
 *   gets `epa += learningRate(n) * error / allianceSize`, where `n` is how many
 *   matches that team had already played;
 * - both alliances of a match are predicted from the ratings as they stood
 *   before the match, so the order of red/blue can't matter.
 *
 * **One forward pass by default** (`DEFAULT_EPA_PASSES`), like Statbotics (T-007, EPA plan steps 2 and 3: on simulated events, 2- and 3-robot alliances,
 * 30 seeds each, this update matched the earlier two-pass `1 / (n + 1)` update within 0.015 mean Spearman, ahead for 3-robot alliances, at half the work).
 * `passes` above 1 replays the schedule from the previous pass's ratings with match counts reset; it is kept for tests only.
 *
 * Elimination matches (`elimination: true`, given after the qualification matches) update at `ELIMINATION_WEIGHT` (1/3) of the normal step and
 * are not counted in a team's matches (`matchesPlayed`, the learning-rate index). The starting rating comes from the qualification matches alone
 * when there are any. Not done (deliberately): the cross-season prior and component ratings.
 */
export function computeEpa(matches: EpaMatch[], options: { passes?: number } = {}): EpaResult {
  const passes = Math.max(1, Math.floor(options.passes ?? DEFAULT_EPA_PASSES));
  const epa = new Map<number, number>();
  const matchesPlayed = new Map<number, number>();
  if (matches.length === 0) return { epa, matchesPlayed };

  const allAlliances = matches.flatMap((m) => [m.red, m.blue]).filter((a) => a.teams.length > 0);
  // The starting rating comes from the qualification matches (elimination scores are from stronger alliances); with none, from whatever was played.
  const qualAlliances = matches.filter((m) => !m.elimination).flatMap((m) => [m.red, m.blue]).filter((a) => a.teams.length > 0);
  const alliances = qualAlliances.length > 0 ? qualAlliances : allAlliances;
  const averageScore = alliances.reduce((sum, a) => sum + a.score, 0) / (alliances.length || 1);
  // The data is the source of truth for alliance size: the mean team count of what was actually played.
  const averageSize = alliances.reduce((sum, a) => sum + a.teams.length, 0) / (alliances.length || 1) || DEFAULT_ALLIANCE_SIZE;
  for (const a of allAlliances) {
    for (const t of a.teams) {
      if (!epa.has(t)) epa.set(t, averageScore / averageSize);
    }
  }

  for (let pass = 0; pass < passes; pass++) {
    const played = new Map<number, number>();
    for (const match of matches) {
      // Predict both alliances from the pre-match ratings, then apply the updates.
      const weight = match.elimination ? ELIMINATION_WEIGHT : 1;
      const updates: { team: number; delta: number }[] = [];
      for (const alliance of [match.red, match.blue]) {
        if (alliance.teams.length === 0) continue;
        const predicted = alliance.teams.reduce((sum, t) => sum + (epa.get(t) ?? 0), 0);
        const error = alliance.score - predicted;
        for (const t of alliance.teams) {
          updates.push({ team: t, delta: (weight * learningRate(played.get(t) ?? 0) * error) / alliance.teams.length });
        }
      }
      for (const { team, delta } of updates) {
        epa.set(team, (epa.get(team) ?? 0) + delta);
        if (!match.elimination) played.set(team, (played.get(team) ?? 0) + 1);
      }
    }
    if (pass === passes - 1) for (const [t, n] of played) matchesPlayed.set(t, n);
  }

  return { epa, matchesPlayed };
}

/**
 * The event's played **qualification** matches in chronological order (the
 * qualification schedule is numbered in play order), then its played **playoff** matches
 * (in match-number order, marked `elimination`), as `EpaMatch`es.
 *
 * Scores have the penalty points each alliance was *awarded* subtracted
 * (`penaltyPoints`, the FIRST API's foul-points-for-this-alliance field), so
 * an opponent's fouls don't inflate a rating. Where the API gave no penalty
 * figure (`null`) the raw score is used as-is. Practice, unplayed, and
 * incomplete (an alliance without teams or a score) matches are skipped.
 */
export function epaMatchesFromOfficial(matches: OfficialMatch[]): EpaMatch[] {
  const complete = (m: OfficialMatch) => m.played && m.red.score !== null && m.blue.score !== null && m.red.teams.length > 0 && m.blue.teams.length > 0;
  const toEpa = (m: OfficialMatch, elimination: boolean): EpaMatch => ({
    red: { teams: m.red.teams, score: Math.max(0, m.red.score! - (m.red.penaltyPoints ?? 0)) },
    blue: { teams: m.blue.teams, score: Math.max(0, m.blue.score! - (m.blue.penaltyPoints ?? 0)) },
    ...(elimination ? { elimination: true } : {}),
  });
  const inOrder = (type: OfficialMatch["matchType"]) => matches.filter((m) => m.matchType === type && complete(m)).sort((a, b) => a.matchNumber - b.matchNumber);
  // Playoffs are played after every qualification match, so they follow them (each group in match-number order).
  return [...inOrder("Qualification").map((m) => toEpa(m, false)), ...inOrder("Playoff").map((m) => toEpa(m, true))];
}

/** Ratings as an array of `{ team, epa, matches }`, best first — handy for tests and for ranking. */
export function rankEpa(result: EpaResult): { team: number; epa: number; matches: number }[] {
  return [...result.epa.entries()]
    .map(([team, epa]) => ({ team, epa, matches: result.matchesPlayed.get(team) ?? 0 }))
    .sort((a, b) => b.epa - a.epa || a.team - b.team);
}
