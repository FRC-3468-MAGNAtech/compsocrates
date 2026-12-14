import type { EventAttendance } from "@/lib/event-attendance";
import { canonicalEventKey, distinctEventKeys, seasonOfEventKey, type EventKeyShape } from "@/lib/events/event-key";
import type { LibraryMatch } from "@/lib/match-library";
import type { PracticeSession } from "@/lib/practice-sessions";
import type { AchievementFacts } from "@/lib/achievements/metrics";
import { factsFromBasis, type AchievementBasis } from "@/lib/achievements/combine";
import { perfectTrialStreak } from "@/lib/achievements/perfect-trial-streak";
import { computeBadges, type BadgeResult } from "@/lib/profile/badges";
import { RECENT_SESSIONS_SHOWN } from "@/lib/profile/config";
import { currentStreak, longestStreak } from "@/lib/profile/streak";
import { computeScoutStats } from "@/lib/scout-stats/engine";
import type { PracticeSessionSummary, ScoutCategory, ScoutCategoryDetail } from "@/lib/scout-stats/types";
import type { ScoutEntry } from "@/lib/scout-entries";
import type { EventSetup } from "@/lib/scout-status/compute";
import type { ScheduleSlot } from "@/lib/scheduler/types";
import type { TeamMember } from "@/lib/team-members";

// P25: what a profile shows, as pure functions over data the app already loads. The accuracy rows come from
// computeScoutStats() — the same engine as Scout Accuracy and My Scouting, so exclusions, the Real Event default
// and the ranking all agree with those pages. Nothing here recomputes accuracy.

export const PROFILE_CATEGORIES: ScoutCategory[] = ["trial", "competitive", "real-event"];

export type CategoryStat = { category: ScoutCategory; detail: ScoutCategoryDetail | null; rank: number | null };

export type EventEntries = { eventCode: string; entries: number };

export type ProfileStats = {
  categories: CategoryStat[];
  /** The latest sessions (Trial + Competitive, most recent first), each with its PC/Mobile platform. */
  recentSessions: PracticeSessionSummary[];
  /** Completed solo practice sessions, all modes. */
  sessionCount: number;
  streak: number;
  longestStreak: number;
  /** T-045 / T-047: days in a row with a 100% Trial session (any game): the run still alive and the longest ever. */
  perfectTrialStreak: { current: number; longest: number };
  /** Events of the shown season where this member has a published assignment, with the event and live entries they scouted there (practice excluded). */
  events: EventEntries[];
  /** The latest session or entry activity (ms), or null when there's none. */
  lastActiveMs: number | null;
  badges: BadgeResult[];
  /** Session 8: the numbers achievements are measured on (the built-ins above are evaluated from the same facts). */
  achievementFacts: AchievementFacts;
  /** T-380: what the facts are computed from, so the work of several programs can be added together. */
  achievementBasis: AchievementBasis;
};

export type ProfileStatsInput = {
  uid: string;
  members: TeamMember[];
  sessions: PracticeSession[];
  entries: ScoutEntry[];
  libraryMatchesById: Map<string, LibraryMatch>;
  /** The attendance lists (Assignments > attendance checklist): the input of the scout stats engine (Event filter), and an event listed with the member counts as attended (T-226). */
  attendance: EventAttendance[];
  /** The event codes where the member has a published assignment (`assignedEventCodes()`): with the attendance lists, what "attended" means on a profile (T-054, T-226). Not canonical yet. */
  assignedEventCodes: readonly string[];
  /**
   * T-390, T-405: the events where the team published any assignment (`teamAssignedEventCodes()`). When given, an attendance-list entry counts only at one of
   * them or at an event where the team has a real-event entry (from `entries`, the whole team's).
   */
  teamAssignedEventCodes?: readonly string[];
  now?: Date;
  /**
   * The season the Events card shows and the program's event-key shape (both from `ProgramConfig`: `event.keyShape`, and the season from
   * `currentSeasonFor(event.seasonKind, ...)`). Without it nothing is filtered or normalized (fixtures only: the profile always passes it).
   */
  eventScope?: { season: number; keyShape: EventKeyShape };
};

const isRealEntry = (e: ScoutEntry) => e.source === "event" || e.source === "live";

// The three badge computations, lifted out of computeProfileStats unchanged so the built-in achievements and the metrics share them.
/** Highest accuracy (0-100) over non-excluded completed sessions, or null. */
export const bestAccuracyOf = (accuracies: number[]): number | null => (accuracies.length > 0 ? Math.max(...accuracies) : null);
/** How many categories are at Excellent status. */
export const excellentCategoryCount = (categories: CategoryStat[]): number => categories.filter((c) => c.detail?.status?.id === "excellent").length;
/** Entries whose complete alliance accuracy is 100% (rounded). */
export const perfectEntryCount = (ownEntries: ScoutEntry[]): number =>
  ownEntries.filter((e) => e.accuracy?.status === "complete" && e.accuracy.value !== null && Math.round(e.accuracy.value * 100) >= 100).length;

export function computeProfileStats(input: ProfileStatsInput): ProfileStats {
  const { uid, members, sessions, entries, libraryMatchesById, attendance } = input;

  const categories: CategoryStat[] = PROFILE_CATEGORIES.map((category) => {
    const result = computeScoutStats({
      category,
      members,
      sessions,
      entries,
      libraryMatchesById,
      attendance,
      roleFilter: [],
      eventFilter: [],
      rankingBasis: "preserve",
      realEventScope: { eventCode: null, variant: "plain" },
    });
    return { category, detail: result.detailsByUid.get(uid) ?? null, rank: result.rows.find((r) => r.uid === uid)?.rank ?? null };
  });

  const detailOf = (c: ScoutCategory) => categories.find((x) => x.category === c)?.detail ?? null;
  const recentSessions = [...(detailOf("trial")?.recentPracticeSessions ?? []), ...(detailOf("competitive")?.recentPracticeSessions ?? [])]
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))
    .slice(0, RECENT_SESSIONS_SHOWN);

  const ownCompleted = sessions.filter((s) => s.uid === uid && s.kind === "solo" && s.status === "completed" && (s.mode === "trial" || s.mode === "competitive"));
  const practiceDates = ownCompleted.map((s) => s.finishedAt ?? s.startedAt);
  const perfectSessions = ownCompleted.map((s) => ({ mode: s.mode as "trial" | "competitive", excluded: !!s.excluded, accuracy: s.accuracy, when: s.finishedAt ?? s.startedAt }));
  const streak = currentStreak(practiceDates, input.now);
  const longest = longestStreak(practiceDates);

  const ownEntries = entries.filter((e) => e.uid === uid && isRealEntry(e) && !e.excluded);
  // Both sides go through the same key canonicalizer, so an alias or a letter-case difference cannot hide an event's entries.
  const scope = input.eventScope;
  const canon = (key: string) => (scope ? canonicalEventKey(scope.keyShape, key) : key);
  const entriesByEvent = new Map<string, number>();
  for (const e of ownEntries) entriesByEvent.set(canon(e.eventCode), (entriesByEvent.get(canon(e.eventCode)) ?? 0) + 1);
  // Attended = the member has a published assignment at that event (match slot, pit or team strategy), or an admin listed them in that event's
  // attendance checklist on Assignments (T-226). Entries never add an event without one of the two.
  // T-390, T-405 (owner, 2026-12-14: "List + real entries"): a listed event counts only where the team scouted for real (an event or live entry by anyone on
  // the team, excluded ones too) or published assignments. Events imported for practice scouting have neither; an event whose schedule was never published
  // in the app (Arkansas 2026) still counts through its entries.
  const teamEvents = input.teamAssignedEventCodes ? new Set([...input.teamAssignedEventCodes, ...entries.filter(isRealEntry).map((e) => e.eventCode)].map(canon)) : null;
  const listedCodes = attendance.filter((a) => a.eventCode && a.uids.includes(uid) && (!teamEvents || teamEvents.has(canon(a.eventCode)))).map((a) => a.eventCode);
  // T-389: one key per event (a bare code and the same code with its season are one event).
  const attendedKeys = scope ? distinctEventKeys(scope.keyShape, [...input.assignedEventCodes, ...listedCodes]) : [...new Set([...input.assignedEventCodes, ...listedCodes].map(canon))];
  const events: EventEntries[] = attendedKeys
    .filter((key) => !scope || seasonOfEventKey(scope.keyShape, key) === scope.season)
    .map((key) => ({ eventCode: key, entries: entriesByEvent.get(key) ?? 0 }))
    .sort((a, b) => b.entries - a.entries || a.eventCode.localeCompare(b.eventCode));

  const activity = [...sessions.filter((s) => s.uid === uid).map((s) => s.finishedAt ?? s.startedAt), ...entries.filter((e) => e.uid === uid).map((e) => e.submittedAt)]
    .map((iso) => Date.parse(iso))
    .filter((t) => Number.isFinite(t));
  const lastActiveMs = activity.length > 0 ? Math.max(...activity) : null;

  const nonExcludedAccuracies = ownCompleted.filter((s) => !s.excluded && s.accuracy !== null).map((s) => s.accuracy as number);
  const bestAccuracy = bestAccuracyOf(nonExcludedAccuracies);
  const excellentCount = excellentCategoryCount(categories);
  const perfectCount = perfectEntryCount(ownEntries);
  const badges = computeBadges({
    sessionCount: ownCompleted.length,
    bestSessionAccuracy: bestAccuracy,
    hasExcellentStatus: excellentCount > 0,
    longestStreakDays: longest,
    // Achievements stay all-time: the card shows one season, but an earned badge is not taken back by a new season.
    eventsAttended: attendedKeys.length,
    hasPerfectAlliance: perfectCount > 0,
  });

  // Season scope (only with an event scope): the Events card's own list, and entries whose event key is in the shown season.
  const seasonEntryCount = scope ? ownEntries.filter((e) => seasonOfEventKey(scope.keyShape, canon(e.eventCode)) === scope.season).length : 0;
  // T-380: the facts come from a basis that another program's basis can be added to (lib/achievements/combine.ts). For one program they are what they always were.
  const achievementBasis: AchievementBasis = {
    sessions: ownCompleted.map((s) => ({ seasonId: s.seasonId, mode: s.mode as "trial" | "competitive", excluded: !!s.excluded, accuracy: s.accuracy, when: s.finishedAt ?? s.startedAt })),
    attended: attendedKeys.length,
    seasonAttended: scope ? events.length : null,
    entries: ownEntries.length,
    seasonEntries: scope ? seasonEntryCount : null,
    perfectEntries: perfectCount,
    excellentCategories: categories.filter((c) => c.detail?.status?.id === "excellent").map((c) => c.category),
    categorySlots: PROFILE_CATEGORIES.length,
  };
  const achievementFacts = factsFromBasis(achievementBasis, input.now);

  const perfect = perfectTrialStreak(perfectSessions, input.now);
  return { categories, recentSessions, sessionCount: ownCompleted.length, streak, longestStreak: longest, perfectTrialStreak: { current: perfect.current, longest: perfect.longest }, events, lastActiveMs, badges, achievementFacts, achievementBasis };
}

export type EventTargetProgress = {
  eventCode: string;
  entries: number;
  /** null when the member has no target at this event. */
  target: number | null;
  /** 0-1, capped at 1; null with no target. */
  completion: number | null;
  /** Where the target came from. */
  source: "manual" | "assignments" | "none";
};

/**
 * Target completion at one event (P16 Scout Status): the member's manual targets from that event's setup (the sum
 * over categories) when an admin set any, else the number of distinct matches Assignments gives them. The Scout Status
 * page's match ranges and category filters aren't re-applied here (a profile doesn't have those controls).
 */
export function eventTargetProgress(input: { uid: string; eventCode: string; entries: ScoutEntry[]; setup: EventSetup | null; slots: ScheduleSlot[] | null | undefined }): EventTargetProgress {
  const { uid, eventCode, setup } = input;
  const done = input.entries.filter((e) => e.uid === uid && isRealEntry(e) && !e.excluded && e.eventCode === eventCode);
  // Scout Status compares the number of entries with the target, so this does too.
  const entries = done.length;

  const manual = setup?.individual[uid];
  const manualValues = manual ? Object.values(manual).filter((v): v is number => typeof v === "number") : [];
  let target: number | null = null;
  let source: EventTargetProgress["source"] = "none";
  if (manualValues.length > 0) {
    target = manualValues.reduce((a, b) => a + Math.max(0, Math.round(b)), 0);
    source = "manual";
  } else {
    const assigned = new Set((input.slots ?? []).filter((s) => s.scoutUid === uid).map((s) => `${s.matchType}|${s.matchNumber}`));
    if (assigned.size > 0) {
      target = assigned.size;
      source = "assignments";
    }
  }
  const completion = target !== null && target > 0 ? Math.min(1, entries / target) : null;
  return { eventCode, entries, target, completion, source };
}
