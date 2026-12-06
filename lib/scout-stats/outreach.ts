import type { PracticeSession } from "@/lib/practice-sessions";

/**
 * T-048: outreach event windows. An admin names the team's outreach events with a first and a last day; the Guest Scout Accuracy page can then be limited to one event's days.
 * The windows are team settings (`teams/{teamId}/outreachConfig/main`), written and read only by the server route (no Firestore rule). Pure logic: parsing what is stored, strict validation
 * of what an admin submits, and which sessions fall inside a window. A day is a plain `YYYY-MM-DD` date in the visitor's own time zone (a session counts on the day it finished).
 */
export type OutreachWindow = { id: string; name: string; startDate: string; endDate: string };

export type OutreachSettings = { version: number; windows: OutreachWindow[]; updatedAt: number | null; updatedBy: string | null };

export const OUTREACH_LIMITS = { windowsMax: 40, nameMax: 60, idMax: 40 } as const;
export const EMPTY_OUTREACH_SETTINGS: OutreachSettings = { version: 0, windows: [], updatedAt: null, updatedBy: null };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A real calendar day written as `YYYY-MM-DD` (2026-02-30 is not one). */
export function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !DAY.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** One line, no control characters or angle brackets, trimmed, at most `nameMax` characters (the same cleaning a typed guest name gets). */
export const cleanWindowName = (raw: string): string => raw.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, OUTREACH_LIMITS.nameMax);

function windowOf(raw: unknown): OutreachWindow | null {
  if (!isRecord(raw)) return null;
  const { id, name, startDate, endDate } = raw;
  if (typeof id !== "string" || !ID.test(id) || typeof name !== "string" || !isDay(startDate) || !isDay(endDate) || endDate < startDate) return null;
  const clean = cleanWindowName(name);
  return clean ? { id, name: clean, startDate, endDate } : null;
}

/** Lenient reader for the stored document: a bad window is dropped, never throws. Windows come back newest first (by start day). */
export function parseOutreachSettings(raw: unknown): OutreachSettings {
  if (!isRecord(raw)) return EMPTY_OUTREACH_SETTINGS;
  const seen = new Set<string>();
  const windows = (Array.isArray(raw.windows) ? raw.windows : [])
    .map(windowOf)
    .filter((w): w is OutreachWindow => w !== null && !seen.has(w.id) && !!seen.add(w.id))
    .slice(0, OUTREACH_LIMITS.windowsMax);
  return {
    version: typeof raw.version === "number" && Number.isInteger(raw.version) && raw.version >= 0 ? raw.version : 0,
    windows: sortWindows(windows),
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : null,
    updatedBy: typeof raw.updatedBy === "string" ? raw.updatedBy : null,
  };
}

export const sortWindows = (windows: readonly OutreachWindow[]): OutreachWindow[] => [...windows].sort((a, b) => b.startDate.localeCompare(a.startDate) || a.name.localeCompare(b.name));

export type OutreachFailure = { ok: false; code: string; error: string };
export type ValidatedOutreach = { ok: true; windows: OutreachWindow[] };

/** Strict validation of the whole list an admin submits (the route calls this; nothing is stored that fails it). Names are cleaned; two windows may overlap (events can). */
export function validateOutreachInput(input: { windows?: unknown }): ValidatedOutreach | OutreachFailure {
  const fail = (code: string, error: string): OutreachFailure => ({ ok: false, code, error });
  if (!Array.isArray(input.windows)) return fail("invalid_windows", "The list of outreach events is not valid.");
  if (input.windows.length > OUTREACH_LIMITS.windowsMax) return fail("too_many", `At most ${OUTREACH_LIMITS.windowsMax} outreach events.`);
  const out: OutreachWindow[] = [];
  const ids = new Set<string>();
  for (const [i, raw] of input.windows.entries()) {
    const label = `Outreach event ${i + 1}`;
    if (!isRecord(raw)) return fail("invalid_windows", `${label} is not valid.`);
    if (typeof raw.id !== "string" || !ID.test(raw.id)) return fail("invalid_id", `${label} has no valid id.`);
    if (ids.has(raw.id)) return fail("duplicate_id", `${label} repeats another event.`);
    ids.add(raw.id);
    const name = typeof raw.name === "string" ? cleanWindowName(raw.name) : "";
    if (!name) return fail("invalid_name", `${label} needs a name.`);
    if (!isDay(raw.startDate) || !isDay(raw.endDate)) return fail("invalid_date", `${name}: pick a first and a last day.`);
    if (raw.endDate < raw.startDate) return fail("invalid_range", `${name}: the last day cannot be before the first day.`);
    out.push({ id: raw.id, name, startDate: raw.startDate, endDate: raw.endDate });
  }
  return { ok: true, windows: sortWindows(out) };
}

/** The visitor's calendar day of an ISO timestamp, in the local time zone (a session counts on the day it finished, else the day it started). */
export function localDay(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Sessions whose day falls in the window, both ends included. A session with no usable time is left out (it cannot be placed in an event). */
export function sessionsInWindow(sessions: readonly PracticeSession[], window: Pick<OutreachWindow, "startDate" | "endDate">): PracticeSession[] {
  return sessions.filter((s) => {
    const day = localDay(s.finishedAt) ?? localDay(s.startedAt);
    return day !== null && day >= window.startDate && day <= window.endDate;
  });
}

/** A new empty window for the editor: a random id (the server only checks its shape), today for both days. */
export function newWindow(today: string, idSuffix: string): OutreachWindow {
  return { id: `o${idSuffix}`.slice(0, OUTREACH_LIMITS.idMax), name: "", startDate: today, endDate: today };
}
