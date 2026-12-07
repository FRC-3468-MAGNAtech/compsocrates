import type { Difficulty } from "@/lib/difficulty";
import type { LibraryMatch } from "@/lib/match-library";
import type { AllianceColor, PracticeSession } from "@/lib/practice-sessions";
import type { MatchType } from "@/lib/events/types";

export type MatchRowStatus = "fresh" | "opened" | "scouted";

export type MatchRow = {
  libraryMatchId: string;
  eventCode: string;
  matchType: MatchType;
  matchNumber: number;
  alliance: AllianceColor;
  teams: number[];
  /** Null when the alliance has no official score yet (a scheduled match nobody has scored): it has no difficulty either. */
  difficulty: Difficulty | null;
  /** False when the alliance has no official score yet: its session shows the totals and "No official score yet", never an accuracy. Absent on every FRC row. */
  scoreKnown?: boolean;
  hasVideo: boolean;
  /** P15: hand-entered rather than imported from the FIRST API — shown as a small "Manual" tag. */
  manual?: boolean;
  /** The match's event name and, for a match imported from CS's `practiceMatches` (read-only), where it came from: what a CS-readable session records for the match. */
  eventName?: string;
  cs?: LibraryMatch["cs"];
  status: MatchRowStatus;
  /** True when the most relevant session (the completed one, or an open one) belongs to the viewer. */
  byYou: boolean;
};

const STATUS_ORDER: Record<MatchRowStatus, number> = { fresh: 0, opened: 1, scouted: 2 };

/**
 * One row per (library match, alliance) that fits `difficulty` — both
 * alliances of a match can each produce their own row. Status is computed
 * team-wide from every `solo` session referencing that library
 * match+alliance (not just the viewer's own), per the spec: Scouted beats
 * Opened beats Fresh; `byYou` reflects whichever session decided the status.
 * Never includes the official score/penalty points — those stay hidden
 * until Results.
 */
export function buildMatchRows(
  matches: LibraryMatch[],
  sessions: PracticeSession[],
  uid: string,
  /** Null lists every alliance whatever its difficulty (including ones with no official score yet). */
  difficulty: Difficulty | null
): MatchRow[] {
  const rows: MatchRow[] = [];

  for (const match of matches) {
    for (const alliance of ["red", "blue"] as const) {
      const side = match.alliances[alliance];
      // An alliance with no teams is one CS never imported (it only keeps alliances that have a video): nothing to scout.
      const scoreKnown = side.scoreKnown !== false;
      const rowDifficulty = scoreKnown ? side.difficulty : null;
      if ((difficulty !== null && rowDifficulty !== difficulty) || side.teams.length === 0) continue;

      const relevant = sessions.filter((s) => s.libraryMatchId === match.id && s.alliance === alliance);
      const completed = relevant.filter((s) => s.status === "completed");
      const opened = relevant.filter((s) => s.status === "in-progress" || s.status === "paused");

      let status: MatchRowStatus = "fresh";
      let byYou = false;
      if (completed.length > 0) {
        status = "scouted";
        byYou = completed.some((s) => s.uid === uid);
      } else if (opened.length > 0) {
        status = "opened";
        byYou = opened.some((s) => s.uid === uid);
      }

      rows.push({
        libraryMatchId: match.id,
        eventCode: match.eventCode,
        matchType: match.matchType,
        matchNumber: match.matchNumber,
        alliance,
        teams: side.teams,
        difficulty: rowDifficulty,
        ...(scoreKnown ? {} : { scoreKnown: false }),
        hasVideo: match.video !== null,
        manual: match.origin === "manual",
        eventName: match.eventName,
        ...(match.cs ? { cs: match.cs } : {}),
        status,
        byYou,
      });
    }
  }

  return sortMatchRows(rows);
}

/** The Event select's "All events" value: no event code can equal it (codes are alphanumeric). */
export const ALL_EVENTS = "__all__";

/** The select only offers "All events" where there is more than one event to combine. */
export function offersAllEvents(events: ReadonlyArray<unknown>): boolean {
  return events.length > 1;
}

/**
 * The event the Event select shows: the picked event, or "All events" when that was picked and is offered. With no pick, or a pick that
 * is no longer in the list, it defaults to "All events" where that is offered (more than one event), else the only event. Null when there
 * are no events.
 */
export function resolveEventChoice(events: ReadonlyArray<{ code: string }>, chosen: string | null): string | null {
  const picked = events.find((e) => e.code === chosen)?.code;
  if (picked) return picked;
  if (offersAllEvents(events)) return ALL_EVENTS;
  return events[0]?.code ?? null;
}

/** The rows of the chosen event, or every row for "All events". No choice (no events) shows nothing. */
export function rowsForEventChoice<T extends { eventCode: string }>(rows: readonly T[], choice: string | null): T[] {
  if (choice === null) return [];
  return choice === ALL_EVENTS ? [...rows] : rows.filter((r) => r.eventCode === choice);
}

/** Fresh first, then Opened, then Scouted; within each group, by match number. */
export function sortMatchRows(rows: MatchRow[]): MatchRow[] {
  return [...rows].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || a.matchNumber - b.matchNumber);
}

/**
 * A random Fresh row, falling back to Opened then Scouted if none are
 * Fresh — the caller filters `rows` down to ones that are actually
 * startable (has video, or the team's placeholder-video setting is on)
 * before calling this, so it only ever picks something playable.
 */
export function pickRandomMatchRow(rows: MatchRow[]): MatchRow | null {
  for (const status of ["fresh", "opened", "scouted"] as const) {
    const pool = rows.filter((r) => r.status === status);
    if (pool.length > 0) return pool[Math.floor(Math.random() * pool.length)];
  }
  return null;
}
