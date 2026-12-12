/**
 * T-326 to T-332: the "already done" checks of the scout forms, as in the old CS (git tag `live-before-v2`): so no team is scouted twice at an event.
 * - Pit Scout and Team Strategy mark each TEAM that already has an entry of the form at the event (the team select).
 * - Match Strategy and Drive Reflection mark each MATCH that already has an entry of the form at the event (the match select), and their match select
 *   lists only the matches the account's own team(s) play in.
 * - The Helper Form (and Lead Scout, and custom forms) get no check. The Match Scout Form has its own per-team-per-match marks (components/scout/team-status.ts).
 * Pure: the page passes the form's own entries for the chosen event (any scout's).
 */
import type { FormType } from "@/lib/forms/types";

export type AlreadyDoneMode = "team" | "match" | null;

const MODE: Partial<Record<FormType, AlreadyDoneMode>> = {
  "pit-scout": "team",
  "team-strategy": "team",
  "match-strategy": "match",
  "drive-reflection": "match",
};

/** Which check a form type shows: per team, per match, or none. */
export function alreadyDoneMode(formType: FormType | undefined): AlreadyDoneMode {
  return (formType && MODE[formType]) ?? null;
}

/** Whether the form's match select lists only the matches of the account's own team(s) (Match Strategy and Drive Reflection). */
export function listsOwnMatchesOnly(formType: FormType | undefined): boolean {
  return alreadyDoneMode(formType) === "match";
}

type EntryLike = { teamNumber?: number | null; matchKey?: string | null; excluded?: boolean };

/** The teams that already have an entry (excluded entries do not count). */
export function doneTeams(entries: readonly EntryLike[]): Set<number> {
  const out = new Set<number>();
  for (const e of entries) if (!e.excluded && typeof e.teamNumber === "number") out.add(e.teamNumber);
  return out;
}

/** The match keys ("Q12", "P3", "F2") that already have an entry (excluded entries do not count). */
export function doneMatchKeys(entries: readonly EntryLike[]): Set<string> {
  const out = new Set<string>();
  for (const e of entries) if (!e.excluded && e.matchKey) out.add(e.matchKey);
  return out;
}

/** True when one of the account's own teams plays in the match. With no own team known, nothing is filtered out. */
export function playsInMatch(match: { redTeams: readonly number[]; blueTeams: readonly number[] }, isOurTeam: (n: number) => boolean, ownKnown: boolean): boolean {
  if (!ownKnown) return true;
  return match.redTeams.some(isOurTeam) || match.blueTeams.some(isOurTeam);
}
