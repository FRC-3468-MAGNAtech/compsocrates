"use client";

import { useCallback, useSyncExternalStore } from "react";
import { storageKey } from "@/config/brand";

// T-315: whether the phone top bar is collapsed to a small pill, remembered in this browser (not per account: it is about the screen, like the
// practice workspace's video split on a phone). Missing or unreadable storage means expanded.

export const TOPBAR_COLLAPSED_KEY = storageKey("topbarCollapsed");
const listeners = new Set<() => void>();

/** The stored value as a flag: only "1" means collapsed. */
export function parseTopbarCollapsed(raw: string | null): boolean {
  return raw === "1";
}

function read(): boolean {
  try {
    return parseTopbarCollapsed(window.localStorage.getItem(TOPBAR_COLLAPSED_KEY));
  } catch {
    return false; // storage blocked (private window): the bar stays expanded
  }
}

export function useTopbarCollapsed(): [boolean, (collapsed: boolean) => void] {
  const collapsed = useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      window.addEventListener("storage", onChange);
      return () => {
        listeners.delete(onChange);
        window.removeEventListener("storage", onChange);
      };
    },
    read,
    () => false
  );

  const set = useCallback((next: boolean) => {
    try {
      if (next) window.localStorage.setItem(TOPBAR_COLLAPSED_KEY, "1");
      else window.localStorage.removeItem(TOPBAR_COLLAPSED_KEY);
    } catch {
      // Couldn't persist; this tab still updates.
    }
    listeners.forEach((l) => l());
    // Pages that size themselves to the window (the practice workspace measures where it starts) re-measure once React has committed the new bar
    // (a timer, not requestAnimationFrame, which a background tab pauses).
    setTimeout(() => window.dispatchEvent(new Event("resize")), 0);
  }, []);

  return [collapsed, set];
}
