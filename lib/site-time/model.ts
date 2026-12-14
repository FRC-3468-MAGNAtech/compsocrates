// T-345 (owner decision 2026-12-13): time on the site, logged with one write per visit. The device adds up the time the site is in active use and the pages
// opened, keeps the running total on the device (so a closed tab loses nothing), and saves it when the tab is hidden or closed, and every 30 minutes. Each
// person has one record per team per day (`{teamId}_{uid}_{day}`), added to with increments; admins read them in Admin Panel > Audit Log. Pure logic here.

export const SITE_TIME_COLLECTION = "siteTime";
/** How often a visible tab counts its time. */
export const TICK_MS = 30_000;
/** No input for this long and the tab is idle: its time stops counting until the next input. */
export const IDLE_MS = 5 * 60_000;
/** A long visit saves at least this often. */
export const FLUSH_EVERY_MS = 30 * 60_000;
/** Hiding the tab saves only when the last save is at least this old (a phone switching apps saves once, not every few seconds); closing always saves. */
export const MIN_HIDDEN_GAP_MS = 5 * 60_000;
/** One tick never counts more than this (a device that slept does not count its sleep). */
const MAX_STEP_MS = 2 * TICK_MS;
const DAY_MS = 86_400_000;

export type SiteTimeDelta = { activeMs: number; pages: number };
/** Time not saved yet, by local day (`YYYY-MM-DD`). */
export type PendingSiteTime = Record<string, SiteTimeDelta>;

/** The device's local day of `ms`. */
export function localDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const isDay = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

function add(pending: PendingSiteTime, day: string, delta: SiteTimeDelta): PendingSiteTime {
  const before = pending[day] ?? { activeMs: 0, pages: 0 };
  return { ...pending, [day]: { activeMs: before.activeMs + delta.activeMs, pages: before.pages + delta.pages } };
}

/** Adds `elapsedMs` of active time to the day of `nowMs` (at most two ticks: a sleeping device does not count its sleep). */
export function addActive(pending: PendingSiteTime, nowMs: number, elapsedMs: number): PendingSiteTime {
  const ms = Math.round(Math.min(Math.max(elapsedMs, 0), MAX_STEP_MS));
  return ms > 0 ? add(pending, localDay(nowMs), { activeMs: ms, pages: 0 }) : pending;
}

/** One more page opened on the day of `nowMs`. */
export const addPage = (pending: PendingSiteTime, nowMs: number): PendingSiteTime => add(pending, localDay(nowMs), { activeMs: 0, pages: 1 });

/** Two pending totals added together (a save that failed goes back into what is pending). */
export function mergePending(a: PendingSiteTime, b: PendingSiteTime): PendingSiteTime {
  return Object.entries(b).reduce((out, [day, delta]) => add(out, day, delta), a);
}

/** The days with something to save (at least a second, or a page). */
export function daysToSave(pending: PendingSiteTime): [string, SiteTimeDelta][] {
  return Object.entries(pending).filter(([, d]) => d.activeMs >= 1000 || d.pages > 0);
}

/** The stored running total, tolerant of anything (a bad value is nothing pending). */
export function parsePending(raw: string | null): PendingSiteTime {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object") return {};
    const out: PendingSiteTime = {};
    for (const [day, d] of Object.entries(value as Record<string, unknown>)) {
      if (!isDay(day) || !d || typeof d !== "object") continue;
      const { activeMs, pages } = d as Record<string, unknown>;
      const ms = typeof activeMs === "number" && Number.isFinite(activeMs) ? Math.round(Math.min(Math.max(activeMs, 0), DAY_MS)) : 0;
      const pg = typeof pages === "number" && Number.isFinite(pages) ? Math.round(Math.max(pages, 0)) : 0;
      if (ms > 0 || pg > 0) out[day] = { activeMs: ms, pages: pg };
    }
    return out;
  } catch {
    return {};
  }
}

export type FlushReason = "start" | "interval" | "hidden" | "close";

/** Should the running total be saved now? Closing and a new visit always save; hiding saves when the last save is old enough; a long visit saves every 30 minutes. */
export function shouldFlush(reason: FlushReason, nowMs: number, lastFlushMs: number, pending: PendingSiteTime): boolean {
  if (daysToSave(pending).length === 0) return false;
  if (reason === "start" || reason === "close") return true;
  if (reason === "hidden") return nowMs - lastFlushMs >= MIN_HIDDEN_GAP_MS;
  return nowMs - lastFlushMs >= FLUSH_EVERY_MS;
}

/** The record id: one per person per team per day. */
export const siteTimeDocId = (teamId: string, uid: string, day: string) => `${teamId}_${uid}_${day}`;
/** The month key admins query by (equality only, so no composite index): `{teamId}_{YYYY-MM}`. */
export const siteTimeMonth = (teamId: string, day: string) => `${teamId}_${day.slice(0, 7)}`;

/** The months the Audit Log shows: this one and the one before. */
export function recentMonths(teamId: string, nowMs: number): [string, string] {
  const d = new Date(nowMs);
  const prev = new Date(d.getFullYear(), d.getMonth() - 1, 1);
  return [siteTimeMonth(teamId, localDay(nowMs)), siteTimeMonth(teamId, localDay(prev.getTime()))];
}

export type SiteTimeRow = { uid: string; day: string; activeMs: number; pages: number };

/** A stored record as a row; null for one that is not a record. */
export function toSiteTimeRow(data: Record<string, unknown>): SiteTimeRow | null {
  const { uid, day, activeMs, pages } = data;
  if (typeof uid !== "string" || !uid || typeof day !== "string" || !isDay(day)) return null;
  return { uid, day, activeMs: typeof activeMs === "number" && activeMs > 0 ? activeMs : 0, pages: typeof pages === "number" && pages > 0 ? pages : 0 };
}

/** Newest day first, then the most time. */
export const sortSiteTime = (rows: readonly SiteTimeRow[]): SiteTimeRow[] => [...rows].sort((a, b) => b.day.localeCompare(a.day) || b.activeMs - a.activeMs);

/** "under a minute", "12 min", "1 h 5 min". */
export function formatActiveTime(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "under a minute";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
}
