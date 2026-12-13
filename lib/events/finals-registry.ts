import type { ActionResult, EventMatch, MatchType } from "@/lib/events/types";
import { finalsMatchNumbers, levelMatchLabel } from "@/lib/scout-status/categories";

// T-366 (owner, 2026-12-12): a playoff match is shown as SF (the bracket) or F (the final series) everywhere it is labelled, not only on Scout Status and
// Assignments. Which playoff numbers are the final series depends on the event's playoff list, which the label helpers do not have, so every fetch of an
// event's playoff matches (`lib/events/matches-client.ts`) records that event's final series here; `playoffLabel` reads it. An event whose playoffs were
// never loaded in this tab keeps the plain "F" label. Stored ids and keys (library ids, form match keys, sub-in keys) still use "F". Pure apart from the map.

const finalsByEvent = new Map<string, ReadonlySet<number>>();
const norm = (eventCode: string) => eventCode.trim().toLowerCase();

/** Records the final series of an event from its playoff matches (any other level is ignored; an empty list changes nothing). */
export function notePlayoffs(eventCode: string, matches: readonly Pick<EventMatch, "type" | "matchNumber" | "series">[]): void {
  const playoffs = matches.filter((m) => m.type === "Playoff").map((m) => ({ matchType: m.type, matchNumber: m.matchNumber, series: m.series }));
  if (!eventCode || playoffs.length === 0) return;
  finalsByEvent.set(norm(eventCode), finalsMatchNumbers(playoffs));
}

/** The playoff numbers of an event's final series, when its playoffs were loaded. */
export const finalsOf = (eventCode: string | null | undefined): ReadonlySet<number> | undefined => (eventCode ? finalsByEvent.get(norm(eventCode)) : undefined);

/** "SF5" or "F14" for a playoff match of a known event; null when the match is not a playoff or its event's playoffs were not loaded. */
export function playoffLabel(match: { matchType: MatchType; matchNumber: number; eventCode?: string | null }): string | null {
  if (match.matchType !== "Playoff") return null;
  const finals = finalsOf(match.eventCode);
  return finals ? levelMatchLabel(match, finals) : null;
}

/** Passes a match fetch through, recording the event's final series when it returned playoff matches. */
export function notingPlayoffs(eventCode: string, res: ActionResult<EventMatch[]>): ActionResult<EventMatch[]> {
  if (res.ok) notePlayoffs(eventCode, res.data);
  return res;
}

/** Tests only. */
export function clearFinalsRegistry(): void {
  finalsByEvent.clear();
}
