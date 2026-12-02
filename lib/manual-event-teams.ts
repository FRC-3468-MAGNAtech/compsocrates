import type { EventTeam } from "@/lib/events/types";

// T-041: teams an admin knows will attend an event before the events API publishes its team list. Pure helpers (no React, no Firebase); the
// stored shape is the team doc's `manualTeamListsByEvent` (`{ [eventCode]: number[] }`, the field the old CS app already used), the write is
// `setManualEventTeams()` in lib/team.ts, and the hook is `useManualEventTeams()` in lib/use-manual-event-teams.ts.

/** Ceiling per event (the largest events have under 100 teams). */
export const MAX_MANUAL_TEAMS = 200;

/** Team numbers are 1 to 5 digits, the range `getTeamByNumber` accepts. */
const MAX_TEAM_NUMBER = 99999;

export type ParsedTeamNumbers = {
  /** Valid, unique, ascending. */
  numbers: number[];
  /** Entries that are not a team number, as typed, for the error message. */
  rejected: string[];
  /** True when more than `MAX_MANUAL_TEAMS` valid numbers were typed (the extra ones are dropped). */
  overLimit: boolean;
};

/** Reads typed text (commas, spaces, semicolons or new lines between numbers; a leading `#` is allowed) into team numbers. */
export function parseTeamNumbers(text: string): ParsedTeamNumbers {
  const seen = new Set<number>();
  const rejected: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const token = raw.replace(/^#/, "");
    if (token === "") continue;
    const n = /^\d{1,5}$/.test(token) ? Number(token) : 0;
    if (n >= 1 && n <= MAX_TEAM_NUMBER) seen.add(n);
    else if (!rejected.includes(raw)) rejected.push(raw);
  }
  const all = [...seen].sort((a, b) => a - b);
  return { numbers: all.slice(0, MAX_MANUAL_TEAMS), rejected, overLimit: all.length > MAX_MANUAL_TEAMS };
}

/** The stored list of one event as clean numbers. The key matches exactly first, then ignoring case; a list that is not numbers (the old per-alliance shape) reads as none. */
export function readManualTeams(lists: unknown, eventCode: string): number[] {
  if (typeof lists !== "object" || lists === null || Array.isArray(lists)) return [];
  const record = lists as Record<string, unknown>;
  const wanted = eventCode.trim().toLowerCase();
  const key = eventCode in record ? eventCode : Object.keys(record).find((k) => k.trim().toLowerCase() === wanted);
  if (key === undefined) return [];
  const raw = record[key];
  const items = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(/[\s,;]+/) : [];
  const seen = new Set<number>();
  for (const item of items) {
    const n = typeof item === "number" ? item : /^\d{1,5}$/.test(String(item).trim()) ? Number(item) : 0;
    if (Number.isInteger(n) && n >= 1 && n <= MAX_TEAM_NUMBER) seen.add(n);
  }
  return [...seen].sort((a, b) => a - b);
}

/** The text box content for a stored list. */
export function formatTeamNumbers(numbers: readonly number[]): string {
  return numbers.join(", ");
}

/** A team the events API does not list (yet): its number and a placeholder name, flagged `manual`. */
export function manualTeam(teamNumber: number): EventTeam {
  const name = `Team ${teamNumber}`;
  return { teamNumber, nameShort: name, nameFull: name, city: null, stateProv: null, country: null, rookieYear: null, manual: true };
}

/** The numbers of `manual` the official list does not carry yet. */
export function manualOnlyNumbers(official: readonly EventTeam[], manual: readonly number[]): number[] {
  const have = new Set(official.map((t) => t.teamNumber));
  return manual.filter((n) => !have.has(n));
}

/**
 * The official list plus a placeholder for every manual number it lacks, ascending by team number. An official entry always wins, so once the
 * events API publishes the list the manual numbers are absorbed and nothing needs cleaning up. With nothing to add `official` is returned itself.
 */
export function withManualTeams(official: readonly EventTeam[], manual: readonly number[]): EventTeam[] {
  const extra = manualOnlyNumbers(official, manual);
  if (extra.length === 0) return official as EventTeam[];
  return [...official, ...extra.map(manualTeam)].sort((a, b) => a.teamNumber - b.teamNumber);
}
