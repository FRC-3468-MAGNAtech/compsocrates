import type { AccuracyStatusInfo } from "@/lib/accuracy/engine";
import type { RoleId } from "@/lib/roles";
import type { AccuracyRangeRow } from "./adjusted-accuracy";

export type ScoutCategory = "trial" | "competitive" | "real-event";

/**
 * How the rank *number* is computed — independent of which rows are
 * visible (that's the role/event filters). "preserve" ranks every team
 * member regardless of any active filter, so a visible scout keeps their
 * true team-wide rank even when the table is narrowed down; the other
 * three re-rank within just the role filter's matches, just the event
 * filter's matches, or their intersection.
 */
export type RankingBasisId = "preserve" | "role" | "event" | "both";

export type RealEventCalculationScope = {
  /** null = "All Events". */
  eventCode: string | null;
  variant: "plain" | "trial" | "competitive";
};

export type SessionFlagSummary = { type: string; title: string; detail: string };

export type PracticeSessionSummary = {
  sessionId: string;
  matchLabel: string;
  /** ISO, `finishedAt`. */
  date: string | null;
  /** 0-100. */
  accuracy: number | null;
  platform: "pc" | "mobile";
  activeFlags: SessionFlagSummary[];
  excluded: boolean;
};

export type RealEventEntrySummary = {
  entryId: string;
  matchLabel: string;
  /** 0-100. */
  accuracy: number | null;
  activeAutoFlagTitles: string[];
  manualFlagReasons: string[];
  excluded: boolean;
};

export type ScoutCategoryDetail = {
  uid: string;
  name: string;
  /** 0-100. */
  averageAccuracy: number | null;
  status: AccuracyStatusInfo | null;
  /** Sessions completed (practice categories) or forms completed (Real Event). */
  sessionsOrForms: number;
  /** Practice categories only — null for Real Event (forms completed already equals entries). */
  totalEntries: number | null;
  /** ISO. */
  lastScoutedAt: string | null;
  /** Most-recent-first. Empty outside practice categories. */
  recentPracticeSessions: PracticeSessionSummary[];
  /** Most-recent-first. Empty outside Real Event. */
  recentRealEntries: RealEventEntrySummary[];
  /** T-355, Real Event only: the Adjusted accuracy (0-100; null when the scout was on no scored alliance). Absent outside Real Event. */
  adjustedAccuracy?: number | null;
  /** T-355, Real Event only: how often the scout's alliances landed in each accuracy range, against the others'. */
  accuracyRanges?: AccuracyRangeRow[];
};

export type ScoutLeaderboardRow = {
  uid: string;
  name: string;
  primaryRole: RoleId;
  secondaryRoles: RoleId[];
  /** 0-100, or null to display "?". */
  accuracy: number | null;
  /** T-355, Real Event only (absent elsewhere): the Adjusted accuracy, 0-100, or null. */
  adjustedAccuracy?: number | null;
  status: AccuracyStatusInfo | null;
  sessionsOrForms: number;
  totalEntries: number | null;
  rank: number | null;
};

export type ScoutStatsSummary = {
  membersWithData: number;
  /** T-391: the shown members who hold a scouting role (`SCOUT_ROLE_IDS`), whether or not they have scouted yet: the top of the scout-to-member ratio. */
  scouts: number;
  totalMembers: number;
  /** 0-100, mean of the currently-shown scouts' accuracy. */
  averageAccuracy: number | null;
  sessionsOrFormsCompleted: number;
  /** Null for Real Event. */
  totalEntries: number | null;
};

/** Data that belongs to no member of the team (no scout id, or a scout who is not on the roster): shown to admins as its own row, never dropped. */
export type UnassignedStats = {
  /** Completed solo sessions (Real Event: 0). */
  sessions: number;
  /** Practice entries of the mode (Real Event: event entries). */
  entries: number;
  /** 0-100 over the unassigned sessions that count (not excluded, with a numeric accuracy), or null. */
  averageAccuracy: number | null;
};

export type ScoutStatsResult = {
  rows: ScoutLeaderboardRow[];
  summary: ScoutStatsSummary;
  detailsByUid: Map<string, ScoutCategoryDetail>;
  /** Only when the input asked for it (`includeUnassigned`); null otherwise, so the default program's result is unchanged. */
  unassigned: UnassignedStats | null;
};
