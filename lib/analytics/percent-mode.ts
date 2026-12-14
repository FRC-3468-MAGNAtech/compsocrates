"use client";

import { useCallback, useSyncExternalStore } from "react";
import { storageKey } from "@/config/brand";

/**
 * T-388 (owner, 2026-12-14: "a toggle"; the owner prefers similarity): every place that compares two scouts shows either the similarity or the difference, by one
 * choice kept in this browser (similarity unless the person picks difference). Similarity is 100 less the difference.
 */
export type PercentMode = "similarity" | "difference";
export const DEFAULT_PERCENT_MODE: PercentMode = "similarity";

/** The number to show for a difference (whole or one-decimal percent) in the chosen mode, rounded to one decimal. */
export function percentIn(mode: PercentMode, differencePercent: number): number {
  const value = mode === "similarity" ? 100 - differencePercent : differencePercent;
  return Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;
}

/** "92% similar" or "8% different". */
export function percentLabel(mode: PercentMode, differencePercent: number): string {
  return `${percentIn(mode, differencePercent)}% ${mode === "similarity" ? "similar" : "different"}`;
}

/** The mode's name as a heading ("Similarity" / "Difference"). */
export const percentModeName = (mode: PercentMode): string => (mode === "similarity" ? "Similarity" : "Difference");

export function parsePercentMode(value: string | null): PercentMode {
  return value === "difference" ? "difference" : DEFAULT_PERCENT_MODE;
}

const KEY = storageKey("compare.percentMode");
const listeners = new Set<() => void>();

function read(): string | null {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null; // storage blocked: the default
  }
}

export function usePercentMode(): [PercentMode, (mode: PercentMode) => void] {
  const saved = useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      window.addEventListener("storage", onChange);
      return () => {
        listeners.delete(onChange);
        window.removeEventListener("storage", onChange);
      };
    },
    read,
    () => null
  );
  const save = useCallback((mode: PercentMode) => {
    try {
      window.localStorage.setItem(KEY, mode);
    } catch {
      // Couldn't persist; this page still switches.
    }
    listeners.forEach((l) => l());
  }, []);
  return [parsePercentMode(saved), save];
}
