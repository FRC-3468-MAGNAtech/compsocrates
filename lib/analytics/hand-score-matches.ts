/**
 * T-369: the hand-entered official scores (Admin Panel > Rescore, `lib/analytics/official-scores.ts`) laid onto the official match list that Match
 * Breakdown and Scout Status show, for a match the API has no score for (it may never be updated). Same rule as the accuracy recompute
 * (`withHandScores`): an API score, once there, wins; an excluded score changes nothing; the API's teams are kept when it lists them. Pure.
 */
import type { HandScore } from "@/lib/analytics/official-scores";
import type { OfficialMatch } from "@/lib/analytics/match-breakdown";

const sameMatch = (m: OfficialMatch, s: HandScore) => m.matchType === s.matchType && m.matchNumber === s.matchNumber;
const hasOfficialScore = (m: OfficialMatch | undefined): boolean => !!m && m.red.score !== null && m.blue.score !== null;

/** `matches` of one event with that event's hand-entered scores applied; a scored match the API does not list is added. */
export function officialWithHandScores(eventCode: string, matches: readonly OfficialMatch[], scores: readonly HandScore[]): OfficialMatch[] {
  const out = [...matches];
  for (const s of scores) {
    if (s.excluded) continue;
    const i = out.findIndex((m) => m.eventCode === eventCode && sameMatch(m, s));
    const api = i >= 0 ? out[i] : undefined;
    if (hasOfficialScore(api)) continue;
    const merged: OfficialMatch = {
      eventCode,
      matchType: s.matchType,
      matchNumber: s.matchNumber,
      played: true,
      series: api?.series ?? null,
      startTime: api?.startTime ?? null,
      red: { teams: api && api.red.teams.length > 0 ? api.red.teams : s.redTeams, score: s.redScore, penaltyPoints: s.redPenaltyPoints },
      blue: { teams: api && api.blue.teams.length > 0 ? api.blue.teams : s.blueTeams, score: s.blueScore, penaltyPoints: s.bluePenaltyPoints },
    };
    if (i >= 0) out[i] = merged;
    else out.push(merged);
  }
  return out;
}

/** Every event's matches with its own hand-entered scores (`scoresByEvent` keyed by the event code as requested). */
export function officialMatchesWithHandScores(matches: readonly OfficialMatch[], scoresByEvent: ReadonlyMap<string, readonly HandScore[]>): OfficialMatch[] {
  if (scoresByEvent.size === 0) return [...matches];
  let out = [...matches];
  for (const [code, scores] of scoresByEvent) if (scores.length > 0) out = officialWithHandScores(code, out, scores);
  return out;
}
