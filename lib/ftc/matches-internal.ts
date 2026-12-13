import "server-only";
import { getDefaultSeason } from "./config";
import { ftcFetch } from "./http";
import type { EventMatch, MatchType } from "@/lib/events/types";
import { lastSeries, sequenceNumber } from "./match-numbering";

// Extracted from lib/ftc/actions.ts's getMatchesForEvent (P7) — that
// function's own requireUser() gate only makes sense for a user-facing
// page; app/api/cron/poll-live-scores and app/api/live/check-scores need
// the identical fetch+merge logic from a trusted server context that has
// no user session to gate on (a CRON_SECRET bearer token and a
// signed-in-but-unrelated-to-the-match-data check, respectively). This
// file holds the actual logic once; both the public Server Action and
// those two routes call it.

type RawMatchTeam = { teamNumber: number; station: string };

type RawMatch = {
  matchNumber: number;
  description?: string | null;
  series?: number | null;
  actualStartTime?: string | null;
  scoreRedFinal?: number | null;
  scoreBlueFinal?: number | null;
  scoreRedFoul?: number | null;
  scoreBlueFoul?: number | null;
  postResultTime?: string | null;
  teams: RawMatchTeam[];
};

type RawScheduleItem = {
  matchNumber: number;
  description?: string | null;
  series?: number | null;
  startTime?: string | null;
  teams: RawMatchTeam[];
};

const TOURNAMENT_LEVEL: Record<Exclude<MatchType, "Practice">, string> = {
  Qualification: "qual",
  Playoff: "playoff",
};

// How a row gets its one "which match is this" number (and why the Finals' games differ): `./match-numbering.ts` (T-360).

/**
 * Builds one EventMatch from the two sources that can describe it: the
 * pre-match `schedule` entry (team pairings, published once the draw/alliance
 * selection happens — absent for matches not yet scheduled) and the `match`
 * result (present only once the match has actually been played). At least
 * one of the two is always provided by the caller.
 */
function toFtcMatch(type: MatchType, schedule: RawScheduleItem | null, match: RawMatch | null, finalSeries: number): EventMatch {
  const source = schedule ?? match!;
  const teamsSource = schedule?.teams ?? match?.teams ?? [];
  const redTeams = teamsSource.filter((t) => t.station.startsWith("Red")).map((t) => t.teamNumber);
  const blueTeams = teamsSource.filter((t) => t.station.startsWith("Blue")).map((t) => t.teamNumber);
  const played = match?.scoreRedFinal !== null && match?.scoreRedFinal !== undefined;
  return {
    id: `${type}-${sequenceNumber(type, source, finalSeries)}`,
    matchNumber: sequenceNumber(type, source, finalSeries),
    type,
    description: source.description ?? null,
    series: source.series ?? null,
    played,
    redTeams,
    blueTeams,
    redScore: match?.scoreRedFinal ?? null,
    blueScore: match?.scoreBlueFinal ?? null,
    redPenaltyPoints: match?.scoreRedFoul ?? null,
    bluePenaltyPoints: match?.scoreBlueFoul ?? null,
    startTime: schedule?.startTime ?? match?.actualStartTime ?? null,
  };
}

/** Throws `FtcApiError` on failure — callers decide how to translate that (an `ActionResult` for the user-facing action, a plain catch for the server routes). */
export async function fetchMatchesForEventInternal(eventCode: string, matchType: MatchType, season?: number): Promise<EventMatch[]> {
  // FIRST's API only publishes official Qualification/Playoff results —
  // practice matches are informal and never tracked.
  if (matchType === "Practice") return [];

  const resolvedSeason = season ?? getDefaultSeason();
  const tournamentLevel = TOURNAMENT_LEVEL[matchType];

  const [scheduleRes, matchesRes] = await Promise.all([
    ftcFetch<{ schedule: RawScheduleItem[] }>(`/${resolvedSeason}/schedule/${eventCode}`, { tournamentLevel }),
    ftcFetch<{ matches: RawMatch[] }>(`/${resolvedSeason}/matches/${eventCode}`, { tournamentLevel }),
  ]);

  const finalSeries = lastSeries([...scheduleRes.schedule, ...matchesRes.matches]);
  const num = (r: { matchNumber: number; series?: number | null }) => sequenceNumber(matchType, r, finalSeries);
  const resultsByKey = new Map(matchesRes.matches.map((m) => [num(m), m]));
  const scheduledKeys = new Set(scheduleRes.schedule.map(num));

  const fromSchedule = scheduleRes.schedule.map((s) => toFtcMatch(matchType, s, resultsByKey.get(num(s)) ?? null, finalSeries));
  const unscheduledResults = matchesRes.matches
    .filter((m) => !scheduledKeys.has(num(m)))
    .map((m) => toFtcMatch(matchType, null, m, finalSeries));

  return [...fromSchedule, ...unscheduledResults].sort((a, b) => a.matchNumber - b.matchNumber);
}
