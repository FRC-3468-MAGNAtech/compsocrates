import type { HandScore } from "@/lib/analytics/official-scores";
import type { ValidMatch } from "@/lib/library/manual-match";

// T-364: Admin Panel > Rescore > "Add to Match Library". A match the official results do not list (its score typed in by hand) is added to the Match
// Library under the imported event, so it can be practised and re-scouted like any other. Pure; the writes are each program's library store.

/** What the add did: the library match's id and whether it was new, or why nothing was written. */
export type HandAddedResult = { ok: true; id: string; created: boolean } | { ok: false; message: string };

/** The library match a hand-entered score describes: its teams and official score, no video, no notes. Unknown penalty points count as 0. */
export function handScoreToMatch(score: Pick<HandScore, "matchType" | "matchNumber" | "redTeams" | "blueTeams" | "redScore" | "blueScore" | "redPenaltyPoints" | "bluePenaltyPoints">): ValidMatch {
  return {
    matchType: score.matchType,
    matchNumber: score.matchNumber,
    red: { teams: [...score.redTeams], score: score.redScore, penaltyPoints: score.redPenaltyPoints ?? 0 },
    blue: { teams: [...score.blueTeams], score: score.blueScore, penaltyPoints: score.bluePenaltyPoints ?? 0 },
    video: null,
    notes: "",
  };
}

/** The library event codes a typed event code may be stored under (as typed, upper case, lower case), each once. */
export function eventCodeCandidates(code: string): string[] {
  const t = code.trim();
  return t === "" ? [] : [...new Set([t, t.toUpperCase(), t.toLowerCase()])];
}

/** The message when no imported event with this code is in the library yet. */
export const notInLibraryMessage = (code: string): string => `${code} is not in the Match Library yet. Import it in Admin Panel > Match Library first, then add the match.`;
