import { currentStreak, longestStreak, uniqueDays } from "@/lib/profile/streak";
import type { MetricValue } from "./metrics";

// T-045: "King of the Hill" counts the longest run of consecutive local days on which the person finished a Trial practice session at 100% accuracy
// (any game). It reuses the practice streak's day logic (`lib/profile/streak.ts`), so a "day" is the same local calendar date everywhere.
// `current` is the run still alive today (or yesterday), for showing to the scout (T-047). Pure: no React, no Firebase.

export type PerfectTrialSession = { mode: "trial" | "competitive" | null; excluded: boolean; accuracy: number | null; when: string | null | undefined };

/** A session counts when it is Trial, not excluded, and its accuracy rounds to 100 (the rounding every other accuracy metric uses). */
export const isPerfectTrialSession = (s: PerfectTrialSession): boolean => s.mode === "trial" && !s.excluded && s.accuracy !== null && Math.round(s.accuracy) >= 100;

export type PerfectTrialStreak = { longest: number; current: number; days: number };

export function perfectTrialStreak(sessions: readonly PerfectTrialSession[], now: Date = new Date()): PerfectTrialStreak {
  const dates = sessions.filter(isPerfectTrialSession).map((s) => s.when);
  return { longest: longestStreak(dates), current: currentStreak(dates, now), days: uniqueDays(dates).length };
}

/** The metric value: the longest run in days, or null when no Trial session was ever at 100% (never a 0 for "nothing yet"). `samples` is the number of perfect days. */
export function perfectTrialStreakFact(sessions: readonly PerfectTrialSession[], now: Date = new Date()): { all: MetricValue; season: null } {
  const s = perfectTrialStreak(sessions, now);
  return { all: { value: s.days > 0 ? s.longest : null, samples: s.days }, season: null };
}
