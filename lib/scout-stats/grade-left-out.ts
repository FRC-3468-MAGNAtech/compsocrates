import { normalizeEventKey } from "@/config/event";
import { storageKey } from "@/config/brand";
import type { ScoutEntry } from "@/lib/scout-entries";

// T-377: the matches a grader leaves out of the grade, kept in this browser per team and event (the owner, 2026-12-13: "left out matches should stay/save").
// Browser storage only, so nothing in the database or its rules changes; another device starts with none left out.

const teamPrefix = (teamId: string) => storageKey(`grade.leftOut.${teamId}.`);
export const leftOutStorageKey = (teamId: string, eventCode: string): string => `${teamPrefix(teamId)}${normalizeEventKey(eventCode)}`;

/** The owner, 2026-12-13: the same left-out matches leave Scout Accuracy's Real Event accuracy too. Every saved event of the team, by normalized event key. */
export function loadAllLeftOut(teamId: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  if (typeof window === "undefined") return out;
  try {
    const storage = window.localStorage;
    const prefix = teamPrefix(teamId);
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key || !key.startsWith(prefix)) continue;
      const keys = parseLeftOut(storage.getItem(key));
      if (keys.size > 0) out.set(key.slice(prefix.length), keys);
    }
  } catch {
    // storage unavailable: nothing left out
  }
  return out;
}

/** Is this a real-event entry of a match left out at its event? */
export function isLeftOutEntry(byEvent: ReadonlyMap<string, ReadonlySet<string>>, e: Pick<ScoutEntry, "source" | "eventCode" | "matchType" | "matchNumber">): boolean {
  if (byEvent.size === 0 || (e.source !== "event" && e.source !== "live")) return false;
  return byEvent.get(normalizeEventKey(e.eventCode))?.has(`${e.matchType}-${e.matchNumber}`) ?? false;
}

/** The stored list, or an empty set for anything that is not a list of strings. */
export function parseLeftOut(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? new Set(value.filter((v): v is string => typeof v === "string")) : new Set();
  } catch {
    return new Set();
  }
}

export function loadLeftOut(teamId: string, eventCode: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    return parseLeftOut(window.localStorage.getItem(leftOutStorageKey(teamId, eventCode)));
  } catch {
    return new Set();
  }
}

/** Saves the list (an empty one removes the key). Storage that is full or blocked leaves the choice for this visit only. */
export function saveLeftOut(teamId: string, eventCode: string, keys: ReadonlySet<string>): void {
  if (typeof window === "undefined") return;
  try {
    const key = leftOutStorageKey(teamId, eventCode);
    if (keys.size === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify([...keys].sort()));
  } catch {
    // storage unavailable: the choice holds for this visit
  }
}
