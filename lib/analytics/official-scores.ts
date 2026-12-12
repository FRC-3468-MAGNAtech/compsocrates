/**
 * T-339 / T-341 to T-344: official match scores entered by hand, for accuracy when the API has no score for a match (it cannot be reached, or the
 * match is missing). Stored per team and event (`officialScores/{teamId}_{eventKey}`, `lib/official-scores.ts`), written by team admins in
 * Admin Panel > Rescore. A hand-entered score counts exactly like an API score (T-341); an API score, once there, wins. An excluded score stays
 * stored but is not used (T-342). Pure.
 */
import type { EventMatch, MatchType } from "@/lib/events/types";

export type HandScore = {
  matchType: MatchType;
  matchNumber: number;
  redTeams: number[];
  blueTeams: number[];
  redScore: number;
  blueScore: number;
  /** Fouls the alliance was awarded (already inside its score), as the API reports them; null when not known. */
  redPenaltyPoints: number | null;
  bluePenaltyPoints: number | null;
  /** T-342: kept but not used for accuracy. */
  excluded: boolean;
  /** The admin who entered it (uid; the person-data registry rewrites it) and when (ISO). */
  enteredBy: string;
  enteredAt: string;
};

export type HandScoreInput = Pick<HandScore, "matchType" | "matchNumber" | "redTeams" | "blueTeams" | "redScore" | "blueScore" | "redPenaltyPoints" | "bluePenaltyPoints">;

const MATCH_TYPES: readonly MatchType[] = ["Practice", "Qualification", "Playoff"];

/** The key the accuracy recompute uses for a match (`Qualification-12`). */
export const handScoreKey = (matchType: MatchType, matchNumber: number) => `${matchType}-${matchNumber}`;

/** The document id: one per team and event (event code trimmed and lower-cased, so a typed code and the active event's code meet). */
export const officialScoresDocId = (teamId: string, eventCode: string) => `${teamId}_${eventCode.trim().toLowerCase()}`;

const isCount = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0;
const isTeam = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;

/** A problem with a typed score, or null when it can be saved. `allianceSize` is the program's robots per alliance. */
export function handScoreProblem(input: HandScoreInput, allianceSize: number): string | null {
  if (!MATCH_TYPES.includes(input.matchType)) return "Pick the match type.";
  if (!isTeam(input.matchNumber)) return "Enter the match number.";
  const all = [...input.redTeams, ...input.blueTeams];
  for (const [label, teams] of [["Red", input.redTeams], ["Blue", input.blueTeams]] as const) {
    if (teams.length === 0) return `${label}: enter the alliance's team numbers.`;
    if (teams.length > allianceSize) return `${label}: at most ${allianceSize} teams.`;
    if (!teams.every(isTeam)) return `${label}: team numbers are whole numbers.`;
  }
  if (new Set(all).size !== all.length) return "A team is in the match twice.";
  if (!isCount(input.redScore) || !isCount(input.blueScore)) return "Enter both alliances' scores (whole numbers, 0 or more).";
  for (const p of [input.redPenaltyPoints, input.bluePenaltyPoints]) if (p !== null && !isCount(p)) return "Penalty points are whole numbers, 0 or more (or left empty).";
  return null;
}

function parseOne(raw: unknown): HandScore | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const teams = (v: unknown) => (Array.isArray(v) ? v.filter(isTeam) : []);
  const penalty = (v: unknown) => (isCount(v) ? v : null);
  if (!MATCH_TYPES.includes(r.matchType as MatchType) || !isTeam(r.matchNumber) || !isCount(r.redScore) || !isCount(r.blueScore)) return null;
  return {
    matchType: r.matchType as MatchType,
    matchNumber: r.matchNumber,
    redTeams: teams(r.redTeams),
    blueTeams: teams(r.blueTeams),
    redScore: r.redScore,
    blueScore: r.blueScore,
    redPenaltyPoints: penalty(r.redPenaltyPoints),
    bluePenaltyPoints: penalty(r.bluePenaltyPoints),
    excluded: r.excluded === true,
    enteredBy: typeof r.enteredBy === "string" ? r.enteredBy : "",
    enteredAt: typeof r.enteredAt === "string" ? r.enteredAt : "",
  };
}

const ORDER: Record<MatchType, number> = { Practice: 0, Qualification: 1, Playoff: 2 };
const byMatch = (a: HandScore, b: HandScore) => ORDER[a.matchType] - ORDER[b.matchType] || a.matchNumber - b.matchNumber;

/** The stored document's scores (a malformed row is skipped), in match order. */
export function parseHandScores(data: unknown): HandScore[] {
  const rows = data && typeof data === "object" ? (data as { scores?: unknown }).scores : null;
  return Array.isArray(rows) ? rows.map(parseOne).filter((s): s is HandScore => s !== null).sort(byMatch) : [];
}

const same = (s: HandScore, matchType: MatchType, matchNumber: number) => s.matchType === matchType && s.matchNumber === matchNumber;

/** The scores with this match's replaced (or added). Re-entering a score keeps whether it was excluded. */
export function upsertHandScore(scores: readonly HandScore[], score: HandScore): HandScore[] {
  const prior = scores.find((s) => same(s, score.matchType, score.matchNumber));
  return [...scores.filter((s) => !same(s, score.matchType, score.matchNumber)), { ...score, excluded: prior?.excluded ?? score.excluded }].sort(byMatch);
}

/** T-343: the scores without this match's. */
export function removeHandScore(scores: readonly HandScore[], matchType: MatchType, matchNumber: number): HandScore[] {
  return scores.filter((s) => !same(s, matchType, matchNumber));
}

/** T-342: the scores with this match's excluded (or used again). */
export function setHandScoreExcluded(scores: readonly HandScore[], matchType: MatchType, matchNumber: number, excluded: boolean): HandScore[] {
  return scores.map((s) => (same(s, matchType, matchNumber) ? { ...s, excluded } : s));
}

/** An API match has an official score for both alliances. */
const hasOfficialScore = (m: EventMatch | undefined): m is EventMatch => !!m && m.redScore !== null && m.blueScore !== null;

/** How a stored score is used: for accuracy, not (excluded), or not because the API now has the match's score (the API wins). */
export type HandScoreUse = "used" | "excluded" | "official";
export function handScoreUse(score: HandScore, apiMatch: EventMatch | undefined): HandScoreUse {
  if (hasOfficialScore(apiMatch)) return "official";
  return score.excluded ? "excluded" : "used";
}

/**
 * The recompute's match lookup with the hand-entered scores laid in (T-341): a match the API has no score for takes the hand-entered score (and the
 * API's teams when it lists them, else the typed ones). A match the API scored, and an excluded score, change nothing.
 */
export function withHandScores(lookup: ReadonlyMap<string, EventMatch>, scores: readonly HandScore[]): Map<string, EventMatch> {
  const out = new Map(lookup);
  for (const s of scores) {
    const key = handScoreKey(s.matchType, s.matchNumber);
    const api = out.get(key);
    if (handScoreUse(s, api) !== "used") continue;
    out.set(key, {
      id: api?.id ?? `${s.matchType}-hand-${s.matchNumber}`,
      matchNumber: s.matchNumber,
      type: s.matchType,
      description: api?.description ?? null,
      series: api?.series ?? null,
      played: true,
      redTeams: api && api.redTeams.length > 0 ? api.redTeams : s.redTeams,
      blueTeams: api && api.blueTeams.length > 0 ? api.blueTeams : s.blueTeams,
      redScore: s.redScore,
      blueScore: s.blueScore,
      redPenaltyPoints: s.redPenaltyPoints,
      bluePenaltyPoints: s.bluePenaltyPoints,
      startTime: api?.startTime ?? null,
    });
  }
  return out;
}
