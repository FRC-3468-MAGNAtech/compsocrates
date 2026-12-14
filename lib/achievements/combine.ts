import { currentStreak, longestStreak } from "@/lib/profile/streak";
import type { ProgramId } from "@/config/programs/types";
import { effectiveAchievements, type AchievementConfig } from "./config";
import { evaluate } from "./engine";
import { METRICS, type AchievementFacts, type MetricValue } from "./metrics";
import { perfectTrialStreak, perfectTrialStreakFact } from "./perfect-trial-streak";
import { practiceMetricFacts, type PracticeSessionFact } from "./practice-game-metrics";
import type { AchievementItem } from "./view";

// T-380: one Achievements page for every program. Pure: no React, no Firebase.
// A program's numbers are kept as a BASIS (the person's own completed practice sessions and a few counts), so two programs' work can be added together
// exactly (streaks over the union of days, the best and average accuracy over all sessions) and the facts recomputed. A program alone gives the same facts
// `computeProfileStats` always gave. The owner chose (2026-12-13) that an achievement both programs have counts the work of both.

/** One completed solo Trial or Competitive session of the person, as the measures need it. `when` is its finish (or start) time. */
export type BasisSession = PracticeSessionFact & { when: string | null | undefined };

export type AchievementBasis = {
  sessions: readonly BasisSession[];
  /** Events attended, all time and this season (null without a season scope). */
  attended: number;
  seasonAttended: number | null;
  /** Real-event entries (event and live, not excluded), all time and this season. */
  entries: number;
  seasonEntries: number | null;
  /** Entries whose complete alliance accuracy is 100%. */
  perfectEntries: number;
  /** The accuracy categories (Trial, Competitive, Real Event) at Excellent status. */
  excellentCategories: readonly string[];
  /** How many categories could be (3 for one program); only the samples count of "excellent-categories". */
  categorySlots: number;
};

export const EMPTY_BASIS: AchievementBasis = { sessions: [], attended: 0, seasonAttended: null, entries: 0, seasonEntries: null, perfectEntries: 0, excellentCategories: [], categorySlots: 3 };

const measured = (value: number | null, samples: number): MetricValue => ({ value, samples });
const counted = (n: number): MetricValue => measured(n, n);

/** The facts the achievements are measured on. For one program this equals what `computeProfileStats` returned before T-380. */
export function factsFromBasis(b: AchievementBasis, now: Date = new Date()): AchievementFacts {
  const n = b.sessions.length;
  const longest = longestStreak(b.sessions.map((s) => s.when));
  const accuracies = b.sessions.filter((s) => !s.excluded && s.accuracy !== null).map((s) => s.accuracy as number);
  const best = accuracies.length > 0 ? Math.max(...accuracies) : null;
  const mean = accuracies.length > 0 ? accuracies.reduce((a, c) => a + c, 0) / accuracies.length : null;
  return {
    "practice-sessions": { all: counted(n), season: null },
    "longest-streak": { all: measured(longest, n), season: null },
    "events-attended": { all: counted(b.attended), season: b.seasonAttended === null ? null : counted(b.seasonAttended) },
    "scout-entries": { all: counted(b.entries), season: b.seasonEntries === null ? null : counted(b.seasonEntries) },
    "best-accuracy": { all: measured(best === null ? null : Math.round(best), accuracies.length), season: null },
    // The same Math.round the status tiers use, so "90" here means Excellent there. A session with no accuracy is not in the list, so it is never a 0.
    "average-accuracy": { all: measured(mean === null ? null : Math.round(mean), accuracies.length), season: null },
    "excellent-categories": { all: measured(new Set(b.excellentCategories).size, b.categorySlots), season: null },
    "perfect-entries": { all: measured(b.perfectEntries, b.entries), season: null },
    // T-045: the longest run of days with a 100% Trial session (any game).
    "perfect-trial-streak": perfectTrialStreakFact(b.sessions, now),
    // T-044: the best session per game and practice mode.
    ...practiceMetricFacts(b.sessions),
  };
}

/** The "Your streaks" numbers from a basis (the practice streak and the 100% Trial streak). */
export function streakNumbersFromBasis(b: AchievementBasis, now: Date = new Date()): { practice: { current: number; longest: number }; perfectTrial: { current: number; longest: number } } {
  const dates = b.sessions.map((s) => s.when);
  const perfect = perfectTrialStreak(b.sessions, now);
  return { practice: { current: currentStreak(dates, now), longest: longestStreak(dates) }, perfectTrial: { current: perfect.current, longest: perfect.longest } };
}

const sumOrNull = (values: (number | null)[]): number | null => (values.every((v) => v === null) ? null : values.reduce<number>((a, v) => a + (v ?? 0), 0));

/**
 * Several programs' work as one basis: sessions together (so a streak can run across programs), counts added, categories at Excellent joined
 * (Trial at Excellent in either program is one Trial). Each program's season is its own, so "this season" adds each program's current season.
 */
export function combineBases(bases: readonly AchievementBasis[]): AchievementBasis {
  if (bases.length === 0) return EMPTY_BASIS;
  if (bases.length === 1) return bases[0];
  return {
    sessions: bases.flatMap((b) => b.sessions),
    attended: bases.reduce((a, b) => a + b.attended, 0),
    seasonAttended: sumOrNull(bases.map((b) => b.seasonAttended)),
    entries: bases.reduce((a, b) => a + b.entries, 0),
    seasonEntries: sumOrNull(bases.map((b) => b.seasonEntries)),
    perfectEntries: bases.reduce((a, b) => a + b.perfectEntries, 0),
    excellentCategories: [...new Set(bases.flatMap((b) => b.excellentCategories))],
    categorySlots: Math.max(...bases.map((b) => b.categorySlots)),
  };
}

/** One program's part of the page: its team's settings, the measures it offers, and the person's work there. */
export type ProgramAchievementPart = { program: ProgramId; config: AchievementConfig; metrics: "all" | readonly string[] | undefined; basis: AchievementBasis };

/** An achievement on the combined page, with the programs it belongs to (in page order). `id` is unique on the page. */
export type ProgramAchievementItem = AchievementItem & { programs: ProgramId[] };

/**
 * The combined list. `parts` are the programs loaded so far, the page's own program first (its names win when a team renamed a built-in);
 * `programs` is every program on the page with its measures, so a built-in is tagged with every program that offers it even before that program is loaded.
 * A built-in counts the work of every loaded program (the owner's choice); a team's custom achievement belongs to its own program and counts that program's work.
 * A built-in a loaded program's team hid loses that program's tag; hidden everywhere loaded, it is not shown.
 */
export function combinedItems(
  parts: readonly ProgramAchievementPart[],
  programs: readonly { program: ProgramId; metrics: "all" | readonly string[] | undefined }[],
  now: Date = new Date(),
): ProgramAchievementItem[] {
  const shared = factsFromBasis(combineBases(parts.map((p) => p.basis)), now);
  const loaded = new Set(parts.map((p) => p.program));
  const items: ProgramAchievementItem[] = [];
  const byBuiltin = new Map<string, ProgramAchievementItem>();
  const hiddenBuiltins = new Map<string, Set<ProgramId>>();

  for (const part of parts) {
    let ownFacts: AchievementFacts | null = null;
    for (const a of effectiveAchievements(part.config, part.metrics)) {
      if (a.builtin && a.hidden) {
        const set = hiddenBuiltins.get(a.def.id) ?? new Set<ProgramId>();
        set.add(part.program);
        hiddenBuiltins.set(a.def.id, set);
        continue;
      }
      if (a.hidden || a.unavailable) continue;
      if (a.builtin) {
        if (byBuiltin.has(a.def.id)) continue;
        const progress = evaluate(a.def, shared);
        if (!progress) continue;
        const item: ProgramAchievementItem = { id: a.def.id, def: a.def, builtin: true, category: METRICS[a.def.metric].category, progress, programs: [] };
        byBuiltin.set(a.def.id, item);
        items.push(item);
      } else {
        ownFacts ??= factsFromBasis(part.basis, now);
        const progress = evaluate(a.def, ownFacts);
        if (!progress) continue;
        items.push({ id: `${part.program}:${a.def.id}`, def: a.def, builtin: false, category: METRICS[a.def.metric].category, progress, programs: [part.program] });
      }
    }
  }

  // Tags: every program that offers the built-in's measure, minus a loaded program whose team hid it. An unloaded program's settings are not known yet.
  for (const item of byBuiltin.values()) {
    const hiddenIn = hiddenBuiltins.get(item.id);
    item.programs = programs
      .filter((p) => {
        const offers = p.metrics === undefined || p.metrics === "all" || p.metrics.includes(item.def.metric);
        return offers && !(loaded.has(p.program) && hiddenIn?.has(p.program));
      })
      .map((p) => p.program);
  }
  return items.filter((i) => i.programs.length > 0);
}

/** The items a program filter keeps: one program's (shared ones included), or every item for null ("All"). */
export function itemsForProgram<T extends { programs: readonly ProgramId[] }>(items: readonly T[], program: ProgramId | null): T[] {
  return program === null ? [...items] : items.filter((i) => i.programs.includes(program));
}
