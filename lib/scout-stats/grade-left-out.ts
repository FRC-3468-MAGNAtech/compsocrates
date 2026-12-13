import { normalizeEventKey } from "@/config/event";
import { storageKey } from "@/config/brand";

// T-377: the matches a grader leaves out of the grade, kept in this browser per team and event (the owner, 2026-12-13: "left out matches should stay/save").
// Browser storage only, so nothing in the database or its rules changes; another device starts with none left out.

export const leftOutStorageKey = (teamId: string, eventCode: string): string => storageKey(`grade.leftOut.${teamId}.${normalizeEventKey(eventCode)}`);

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
