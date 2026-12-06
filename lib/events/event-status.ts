import type { EventLifecycleStatus, EventInfo } from "@/lib/events/types";

// Deliberately not "use server"/"use client" and free of any API/Firebase
// imports: this is the one place an event's lifecycle status is derived, used
// by the provider mappers that build `EventInfo.status` (lib/frc/tba-map.ts) and
// by every client page that needs a *fresh* status (Event Selection, the
// active-events hook) — `EventInfo.status` is frozen at fetch time, so an event
// stored on the team doc days ago would otherwise still read "upcoming".

import { resolveEventTimeZone } from "@/lib/events/event-timezone";

export type EventStatusInput = Pick<EventInfo, "dateStart" | "dateEnd"> & { timezone?: string | null; country?: string | null; stateProv?: string | null };

/** Calendar date (YYYY-MM-DD) of `now` in the event's own timezone, falling back to the viewer's local timezone. */
export function calendarDay(now: Date, timeZone?: string | null): string {
  if (timeZone) {
    try {
      // en-CA formats as YYYY-MM-DD.
      return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    } catch {
      // Unknown timezone id — fall through to local time.
    }
  }
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * **Upcoming** — starts after today; **In Progress** — today falls between
 * the start and end dates (both inclusive); **Completed** — the end date has
 * passed. Compares whole calendar days, never instants, so an event that runs
 * "Nov 8" is in progress all of Nov 8 in its own timezone regardless of how
 * the API's date-only strings would parse into a UTC midnight.
 */
export function getEventStatus(event: EventStatusInput, now: Date | number = new Date()): EventLifecycleStatus {
  // The event's zone settled from the API's own zone or, failing that, from where the event is (`resolveEventTimeZone`).
  const today = calendarDay(typeof now === "number" ? new Date(now) : now, resolveEventTimeZone(event));
  const start = event.dateStart.slice(0, 10);
  const end = event.dateEnd.slice(0, 10);
  if (today < start) return "upcoming";
  if (today > end) return "completed";
  return "in-progress";
}

export type EventStatusFilter = "all" | EventLifecycleStatus;
export type EventSort = "status" | "newest" | "oldest";

export const EVENT_STATUS_ORDER: EventLifecycleStatus[] = ["in-progress", "upcoming", "completed"];

const byStart = (a: EventInfo, b: EventInfo) => a.dateStart.localeCompare(b.dateStart) || a.name.localeCompare(b.name);
const byEnd = (a: EventInfo, b: EventInfo) => a.dateEnd.localeCompare(b.dateEnd) || a.name.localeCompare(b.name);

/**
 * "status": In Progress, then Upcoming (soonest first), then Completed (most
 * recent first) — so Completed events always sit below Upcoming ones.
 * "newest" / "oldest": by start date, ignoring status. Never mutates `events`.
 */
export function sortEvents<T extends EventInfo>(events: T[], sort: EventSort, now: Date | number = new Date()): T[] {
  if (sort === "newest") return [...events].sort((a, b) => byStart(b, a));
  if (sort === "oldest") return [...events].sort(byStart);

  const rank = (e: EventInfo) => EVENT_STATUS_ORDER.indexOf(getEventStatus(e, now));
  return [...events].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 2) return byEnd(b, a); // completed: most recent first
    return byStart(a, b); // in progress / upcoming: soonest first
  });
}

export function countEventsByStatus(events: EventInfo[], now: Date | number = new Date()): Record<EventStatusFilter, number> {
  const counts: Record<EventStatusFilter, number> = { all: events.length, "in-progress": 0, upcoming: 0, completed: 0 };
  for (const e of events) counts[getEventStatus(e, now)] += 1;
  return counts;
}

/**
 * The season a program is in right now. "calendar" programs use the configured game season (falling back to
 * the calendar year); "start-year" programs are named for the year the season starts in (Sept to Aug).
 */
export function currentSeasonFor(seasonKind: "calendar" | "start-year", now: Date | number = new Date(), configured?: number): number {
  const d = typeof now === "number" ? new Date(now) : now;
  if (seasonKind === "calendar") return configured ?? d.getFullYear();
  return d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1;
}

/**
 * True when an event is over and must never read as live: its end date has passed (in its own timezone), or, with
 * no dates at all (a placeholder built from a bare key), it belongs to an earlier season than `currentSeason`.
 */
export function hasEventEnded(event: Partial<EventStatusInput> & { season?: number | null }, now: Date | number, currentSeason: number | null): boolean {
  if (event.dateStart && event.dateEnd) return getEventStatus({ dateStart: event.dateStart, dateEnd: event.dateEnd, timezone: event.timezone }, now) === "completed";
  if (event.dateEnd) return calendarDay(typeof now === "number" ? new Date(now) : now, event.timezone) > event.dateEnd.slice(0, 10);
  return typeof event.season === "number" && currentSeason !== null && event.season < currentSeason;
}
