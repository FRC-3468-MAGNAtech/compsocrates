import { getEventStatus, hasEventEnded, type EventStatusInput } from "@/lib/events/event-status";

// T-093: when a recap is available. The trigger is the event's end date (the same `dateEnd` for both programs, decided 2026-12-05): available
// once the end date has passed in the event's own time zone. An event with no end date NEVER recaps on its own (no guessing from the season);
// it unlocks only when an admin sets a recap date. A team's recap date, when set, replaces the end date for that team: the recap opens that day.

export type RecapEvent = Partial<EventStatusInput>;

/** A `YYYY-MM-DD` string, or null for anything else. */
export function parseRecapDate(value: unknown): string | null {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim()) ? value.trim() : null;
}

export function isRecapAvailable(input: { event: RecapEvent; now: Date | number; recapDate?: string | null }): boolean {
  const { event, now } = input;
  const override = parseRecapDate(input.recapDate);
  if (override) {
    // Opens ON the date: "not upcoming" means today is the date or later (same calendar-day compare as the event status).
    return getEventStatus({ dateStart: override, dateEnd: override, timezone: event.timezone, country: event.country, stateProv: event.stateProv }, now) !== "upcoming";
  }
  if (!event.dateEnd) return false;
  // The third argument is never read here: with a `dateEnd` the season fallback of hasEventEnded does not apply.
  return hasEventEnded({ dateStart: event.dateStart || event.dateEnd, dateEnd: event.dateEnd, timezone: event.timezone, country: event.country, stateProv: event.stateProv }, now, null);
}
