import type { EventAttendance } from "@/lib/event-attendance";
import type { LibraryMatch } from "@/lib/match-library";
import type { PracticeSession } from "@/lib/practice-sessions";
import type { ScoutEntry } from "@/lib/scout-entries";
import { computeScoutStats, defaultSeasonOfEntry, type SeasonOfEntry } from "@/lib/scout-stats/engine";
import type { ScoutCategory } from "@/lib/scout-stats/types";
import type { TeamMember } from "@/lib/team-members";
import type { ShowcaseCandidate } from "./showcase";
import { countsForBestScout, type BestScoutSeason } from "./showcase-season";

/**
 * The Best Scout inputs for a whole team, in the Best Scout season only (T-046, T-234: the season's game from its start, plus practice on related games): the same numbers Scout Accuracy shows for its three categories, read through the same engine
 * (`computeScoutStats`), so the two pages cannot disagree. Practice accuracy and session counts come from the practice sessions of the game; real-event accuracy and the
 * number of forms completed come from the real-event entries of the game's forms. Pure: the caller passes data it has already loaded (no read happens here).
 */
export type ShowcaseSources = {
  members: TeamMember[];
  sessions: PracticeSession[];
  entries: ScoutEntry[];
  libraryMatchesById: Map<string, LibraryMatch>;
  attendance: EventAttendance[];
  /** The Best Scout season (T-234): its game and when it started (null: no date cut-off). */
  season: Pick<BestScoutSeason, "seasonId" | "startsAt">;
  /** Older games whose practice counts too, from the season's start (the settings' `relatedGames`). */
  relatedGames?: readonly string[];
  /** Which game an entry belongs to; absent = the default program's rule. */
  seasonOfEntry?: SeasonOfEntry;
  /** A program with its own session store counts practice entries from the entries alone. */
  entriesOnlyCount?: boolean;
};

export function buildShowcaseCandidates(src: ShowcaseSources): ShowcaseCandidate[] {
  const gameOfEntry = src.seasonOfEntry ?? defaultSeasonOfEntry;
  // An excluded session (a team lead flagged it out of accuracy) counts for nothing here, not even as a completed session.
  const related = src.relatedGames ?? [];
  const sessions = src.sessions.filter((s) => !s.excluded && countsForBestScout({ gameId: s.seasonId, at: s.startedAt, practice: true }, src.season, related));
  const entries = src.entries.filter((e) => countsForBestScout({ gameId: gameOfEntry(e), at: e.submittedAt, practice: e.source === "practice" }, src.season, related));
  const run = (category: ScoutCategory) =>
    computeScoutStats({
      category,
      members: src.members,
      sessions,
      entries,
      libraryMatchesById: src.libraryMatchesById,
      attendance: src.attendance,
      roleFilter: [],
      eventFilter: [],
      rankingBasis: "preserve",
      realEventScope: { eventCode: null, variant: "plain" },
      // Already filtered above (the season's game and any related ones), so the engine filters no further.
      seasonId: null,
      seasonOfEntry: src.seasonOfEntry,
      entriesOnlyCount: src.entriesOnlyCount,
    }).rows;
  const trial = new Map(run("trial").map((r) => [r.uid, r]));
  const competitive = new Map(run("competitive").map((r) => [r.uid, r]));
  const event = new Map(run("real-event").map((r) => [r.uid, r]));
  return src.members.map((m) => ({
    uid: m.uid,
    trialAccuracy: trial.get(m.uid)?.accuracy ?? null,
    competitiveAccuracy: competitive.get(m.uid)?.accuracy ?? null,
    eventAccuracy: event.get(m.uid)?.accuracy ?? null,
    practiceSessions: (trial.get(m.uid)?.sessionsOrForms ?? 0) + (competitive.get(m.uid)?.sessionsOrForms ?? 0),
    eventForms: event.get(m.uid)?.sessionsOrForms ?? 0,
  }));
}
