import { canonicalEventKey, type EventKeyShape } from "@/lib/events/event-key";
import { calendarDay, type EventStatusInput } from "@/lib/events/event-status";
import { resolveEventTimeZone } from "@/lib/events/event-timezone";

// T-112: which event a Judge Book card belongs to. Cards carry no event, only the time they were written or last edited, so the recap decides
// by the calendar (owner choice 2026-12-06: the recommended rule). Pure; compares whole calendar days in the event's own time zone, like the
// event status does.
//
// The rule: a card belongs to the FIRST of the team's dated events whose end date is on or after the card's day, and no earlier than
// `JUDGING_LOOKBACK_DAYS` before that event starts. A card outside every event belongs to none. Windows never overlap, so a card is counted once.
// An event with no end date gets no judging window (the same no-guessing rule as `isRecapAvailable`).

export const JUDGING_LOOKBACK_DAYS = 60;

export type JudgingEvent = { key: string } & Partial<EventStatusInput>;

export type JudgingWindow = {
  /** First and last calendar day (`YYYY-MM-DD`, inclusive) of the window, in the event's own time zone. */
  fromDay: string;
  toDay: string;
  /** The event's time zone, or null (then the viewer's own, as the event status does). */
  zone: string | null;
};

/** `day` shifted by `delta` calendar days (`YYYY-MM-DD` in and out, no time zone involved). */
export function addDays(day: string, delta: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

/** The window of every dated event, by canonical event key. Events without an end date are left out; the same event given twice counts once. */
export function judgingWindows(events: readonly JudgingEvent[], keyShape: EventKeyShape): Map<string, JudgingWindow> {
  const byKey = new Map<string, { key: string; start: string; end: string; zone: string | null }>();
  for (const e of events) {
    const key = canonicalEventKey(keyShape, e.key);
    const end = e.dateEnd?.slice(0, 10);
    if (!key || !end || !/^\d{4}-\d{2}-\d{2}$/.test(end)) continue;
    const rawStart = (e.dateStart || e.dateEnd || "").slice(0, 10);
    const start = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) && rawStart <= end ? rawStart : end;
    byKey.set(key, { key, start, end, zone: resolveEventTimeZone({ timezone: e.timezone, country: e.country, stateProv: e.stateProv }) });
  }
  const sorted = [...byKey.values()].sort((a, b) => a.end.localeCompare(b.end) || a.key.localeCompare(b.key));
  const out = new Map<string, JudgingWindow>();
  let previousEnd: string | null = null;
  for (const e of sorted) {
    const earliest = addDays(e.start, -JUDGING_LOOKBACK_DAYS);
    const fromDay = previousEnd !== null && addDays(previousEnd, 1) > earliest ? addDays(previousEnd, 1) : earliest;
    out.set(e.key, { fromDay, toDay: e.end, zone: e.zone });
    previousEnd = e.end;
  }
  return out;
}

/** Whether a card time (epoch ms) falls inside the window, by its calendar day in the event's own time zone. */
export function inJudgingWindow(window: JudgingWindow | undefined, ms: number): boolean {
  if (!window || !Number.isFinite(ms)) return false;
  const day = calendarDay(new Date(ms), window.zone);
  return day >= window.fromDay && day <= window.toDay;
}
