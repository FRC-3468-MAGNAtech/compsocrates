import type { ScoutEntry } from "@/lib/scout-entries";
import type { PracticeSession } from "@/lib/practice-sessions";
import { eventCodesIncludeTest, isTestEntry } from "@/lib/events/app-testing";
import { isRescoutExcluded } from "@/lib/analytics/rescout-flag";
import { laterDuplicateIds } from "@/lib/analytics/duplicates";
import { eventCodeIn, resolveEventCodes, type AnalyticsFilters } from "@/lib/analytics/filters";

// Pure selection logic for the shared Analytics dataset (P10). The realtime
// subscriptions live in data-context.tsx; this module only turns "every entry
// the team has" + a filter state into the entries each page may use.

/** The slice of a practice session an entry needs joined onto it. */
export type SessionAccuracy = Pick<PracticeSession, "accuracy" | "excluded" | "scoutedTotal" | "penaltyPoints" | "officialScore">;

/**
 * A scout entry joined to its **alliance-match accuracy** — the number the
 * accuracy filter and every stat's "avg accuracy" use.
 *
 * Accuracy is never recomputed here: real-event entries carry the value the
 * shared engine already stored on them (`lib/analytics/recompute.ts`), and
 * practice/live entries take their session's accuracy (practice scoring is per
 * session, both robots). For practice entries
 * `accuracy` is also replaced by the session's, exactly as Match Scout
 * Analytics has always displayed it.
 */
export type AnalyticsEntry = ScoutEntry & {
  /** Whole-alliance accuracy as a 0-100 percent, or `null` when it can't be computed (e.g. the other robot wasn't scouted). */
  allianceAccuracy: number | null;
  /** Excluded from stats — the entry itself (real events) or its session (practice). Always ignored by stats. */
  isExcluded: boolean;
  /** T-349 / T-351: a later entry of a robot already scouted in this match (the oldest is used). Excluded from every stat; listed struck through where excluded entries are. */
  isLaterDuplicate?: boolean;
};

export function toAnalyticsEntry(entry: ScoutEntry, session?: SessionAccuracy | null, laterDuplicate = false): AnalyticsEntry {
  if (entry.source === "event") {
    const acc = entry.accuracy;
    const allianceAccuracy = acc && acc.status === "complete" && acc.value !== null ? acc.value * 100 : null;
    return { ...entry, allianceAccuracy, isExcluded: entry.excluded || isRescoutExcluded(entry) || laterDuplicate, ...(laterDuplicate ? { isLaterDuplicate: true } : {}) };
  }

  // T-198: a practice session whose re-scout check failed (a live flag on its entries) is left out of the practice stats, like a live alliance.
  if (!session || session.accuracy === null) {
    return { ...entry, accuracy: null, allianceAccuracy: null, isExcluded: entry.excluded || !!session?.excluded || isRescoutExcluded(entry) };
  }
  return {
    ...entry,
    accuracy: {
      status: "complete",
      value: session.accuracy / 100,
      scoutedTotal: session.scoutedTotal,
      penaltyPoints: session.penaltyPoints,
      officialScore: session.officialScore,
    },
    allianceAccuracy: session.accuracy,
    isExcluded: entry.excluded || session.excluded || isRescoutExcluded(entry),
  };
}

/**
 * Compared on the whole percent the UI displays (the same rounding
 * `getStatus` uses), so an alliance shown as "75%" passes a 75% threshold
 * instead of being dropped for being 74.6.
 */
export function passesAccuracy(entry: Pick<AnalyticsEntry, "allianceAccuracy">, threshold: number | null): boolean {
  if (threshold === null) return true;
  return entry.allianceAccuracy !== null && Math.round(entry.allianceAccuracy) >= threshold;
}

/** Game, event, and Practice (mode/source) — everything except accuracy and exclusion. */
export function isInScope(entry: ScoutEntry, filters: AnalyticsFilters, eventCodes: string[] | null, gameFormIds?: ReadonlySet<string>): boolean {
  // P21: a Game (season) can be scouted with more than one form (the built-in, an edited copy, a custom form made active), so scope by the season's set of form ids when given.
  if (gameFormIds ? !gameFormIds.has(entry.formId) && entry.formId !== filters.gameId : entry.formId !== filters.gameId) return false;
  if (eventCodes !== null && !eventCodeIn(eventCodes, entry.eventCode)) return false;
  // T-005: an App Testing entry is in scope only when App Testing is chosen as an event (never under "All events" or the active events).
  if (isTestEntry(entry) && !eventCodesIncludeTest(eventCodes)) return false;

  if (!filters.practice) return entry.source === "event";

  // Practice data: practice + live entries, never real-event ones. Same
  // semantics as P9's Match Analytics toggle — a specific Mode (Trial /
  // Competitive) only matches `practice` entries, since live entries have no mode.
  if (entry.source === "event") return false;
  if (filters.practiceMode !== "all" && entry.mode !== filters.practiceMode) return false;
  if (filters.practiceSource !== "all" && entry.source !== filters.practiceSource) return false;
  return true;
}

export type SelectOptions = {
  /** Apply the accuracy threshold. Off for the raw Match Scout Analytics table. Default true. */
  applyAccuracy?: boolean;
  /** Keep excluded entries. Only the raw Match Scout Analytics table wants them (it shows and toggles exclusion). Default false. */
  includeExcluded?: boolean;
};

export type EntrySelection = {
  /** Everything matching Game / Event / Practice — the "M" in "N of M entries shown". */
  scope: AnalyticsEntry[];
  /** What a page may actually use: `scope` minus excluded entries, minus those under the accuracy threshold. The "N". */
  used: AnalyticsEntry[];
};

/** Every entry joined to its practice session's accuracy (`toAnalyticsEntry`), in the entries' order. Depends only on the data, never on a filter. */
export function joinEntries(entries: readonly ScoutEntry[], sessionsById: ReadonlyMap<string, SessionAccuracy>): AnalyticsEntry[] {
  const later = laterDuplicateIds(entries);
  return entries.map((entry) => toAnalyticsEntry(entry, entry.sessionId ? sessionsById.get(entry.sessionId) : null, later.has(entry.id)));
}

export function selectAnalyticsEntries(
  input: {
    entries: ScoutEntry[];
    sessionsById: Map<string, SessionAccuracy>;
    filters: AnalyticsFilters;
    /** The team's active event codes — only consulted for the `active` event scope. */
    activeEventCodes: string[];
    /** P21: every form id that counts as the filter's Game (default: just the Game's own id). */
    gameFormIds?: ReadonlySet<string>;
    /**
     * `joinEntries(entries, sessionsById)`, done once per data change and passed in, so a FILTER change (event, game, accuracy) only filters: it no longer
     * re-joins every entry to its session and allocates a new object per entry. Same length and order as `entries`. Absent = join on the way, as before.
     */
    joined?: readonly AnalyticsEntry[];
  },
  options: SelectOptions = {}
): EntrySelection {
  const { applyAccuracy = true, includeExcluded = false } = options;
  const eventCodes = resolveEventCodes(input.filters, input.activeEventCodes);

  const scope: AnalyticsEntry[] = [];
  const { entries, joined } = input;
  // T-351 (owner's check, 2026-12-12): a later duplicate is excluded like an entry an admin excluded: out of every stat, and listed (struck through) only
  // where excluded entries are listed, so it can be seen that it is left out
  const later = joined ? null : laterDuplicateIds(entries);
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (!isInScope(entry, input.filters, eventCodes, input.gameFormIds)) continue;
    if (joined) {
      scope.push(joined[i]);
      continue;
    }
    const session = entry.sessionId ? input.sessionsById.get(entry.sessionId) : null;
    scope.push(toAnalyticsEntry(entry, session, later!.has(entry.id)));
  }

  const used = scope.filter((e) => (includeExcluded || !e.isExcluded) && (!applyAccuracy || passesAccuracy(e, input.filters.accuracy)));
  return { scope, used };
}
