import { describe, expect, it } from "vitest";
import { PROGRAMS } from "@/config/programs";
import { computeProfileStats } from "@/lib/profile/stats";
import type { PracticeSession } from "@/lib/practice-sessions";
import type { TeamMember } from "@/lib/team-members";
import { BUILTIN_ACHIEVEMENTS, KING_OF_THE_HILL_DAYS, KING_OF_THE_HILL_ID } from "./builtins";
import { parseAchievementConfig, validateConfigInput } from "./config";
import { evaluate } from "./engine";
import { METRICS } from "./metrics";
import { isPerfectTrialSession, perfectTrialStreak, perfectTrialStreakFact, type PerfectTrialSession } from "./perfect-trial-streak";
import { buildItems } from "./view";

// Local noon on March `day` 2026, so a time-zone offset cannot move it to another local day.
const at = (day: number, hour = 12) => new Date(2026, 2, day, hour).toISOString();
const s = (day: number, o: Partial<PerfectTrialSession> = {}): PerfectTrialSession => ({ mode: "trial", excluded: false, accuracy: 100, when: at(day), ...o });
const now = new Date(2026, 2, 20, 9);

describe("which sessions count", () => {
  it("a Trial session at 100% (rounded) that is not excluded", () => {
    expect(isPerfectTrialSession(s(1))).toBe(true);
    expect(isPerfectTrialSession(s(1, { accuracy: 99.6 }))).toBe(true);
    expect(isPerfectTrialSession(s(1, { accuracy: 99.4 }))).toBe(false);
    expect(isPerfectTrialSession(s(1, { mode: "competitive" }))).toBe(false);
    expect(isPerfectTrialSession(s(1, { mode: null }))).toBe(false);
    expect(isPerfectTrialSession(s(1, { excluded: true }))).toBe(false);
    expect(isPerfectTrialSession(s(1, { accuracy: null }))).toBe(false);
  });
});

describe("the streak", () => {
  it("five perfect days in a row is 5; a gap or a day below 100% breaks it", () => {
    expect(perfectTrialStreak([s(1), s(2), s(3), s(4), s(5)], now).longest).toBe(5);
    expect(perfectTrialStreak([s(1), s(2), s(3), s(4), s(6)], now).longest).toBe(4);
    expect(perfectTrialStreak([s(1), s(2), s(3, { accuracy: 98 }), s(4), s(5)], now).longest).toBe(2);
  });

  it("two sessions on one day are one day; a non-perfect or Competitive session adds no day", () => {
    expect(perfectTrialStreak([s(1, { when: at(1, 9) }), s(1, { when: at(1, 18) }), s(2)], now)).toMatchObject({ longest: 2, days: 2 });
    expect(perfectTrialStreak([s(1), s(2, { mode: "competitive" }), s(3)], now).longest).toBe(1);
  });

  it("any game counts: the streak does not look at the game", () => {
    expect(perfectTrialStreak([s(1), s(2), s(3), s(4), s(5)], now).longest).toBe(5);
  });

  it("the current run is alive through today or yesterday, and 0 after that", () => {
    expect(perfectTrialStreak([s(18), s(19), s(20)], now).current).toBe(3);
    expect(perfectTrialStreak([s(18), s(19)], now).current).toBe(2);
    expect(perfectTrialStreak([s(10), s(11), s(12)], now)).toMatchObject({ current: 0, longest: 3 });
  });

  it("ignores a bad date", () => {
    expect(perfectTrialStreak([s(1, { when: "nope" }), s(2, { when: null })], now)).toEqual({ longest: 0, current: 0, days: 0 });
  });

  it("the metric is null with no perfect day (never a 0 for no data)", () => {
    expect(perfectTrialStreakFact([], now).all).toEqual({ value: null, samples: 0 });
    expect(perfectTrialStreakFact([s(1, { accuracy: 80 })], now).all).toEqual({ value: null, samples: 0 });
    expect(perfectTrialStreakFact([s(1), s(2)], now).all).toEqual({ value: 2, samples: 2 });
  });
});

describe("King of the Hill", () => {
  const def = BUILTIN_ACHIEVEMENTS.find((d) => d.id === KING_OF_THE_HILL_ID)!;
  it("is a built-in for 5 days on the new measure, all-time", () => {
    expect(def).toMatchObject({ name: "King of the Hill", metric: "perfect-trial-streak", threshold: 5, scope: "all", hidden: false });
    expect(KING_OF_THE_HILL_DAYS).toBe(5);
    expect(METRICS["perfect-trial-streak"]).toMatchObject({ unit: "days", seasonScope: false, usesSamples: false });
  });

  it("4 days is progress, 5 days is earned, no perfect day is no data", () => {
    expect(evaluate(def, { "perfect-trial-streak": perfectTrialStreakFact([s(1), s(2), s(3), s(4)], now) })).toMatchObject({ current: 4, earned: false, noData: false });
    expect(evaluate(def, { "perfect-trial-streak": perfectTrialStreakFact([s(1), s(2), s(3), s(4), s(5)], now) })).toMatchObject({ current: 5, earned: true });
    expect(evaluate(def, { "perfect-trial-streak": perfectTrialStreakFact([], now) })).toMatchObject({ earned: false, noData: true });
  });

  it("both programs show it (a shared measure), and an earned run stays earned after the streak is over", () => {
    for (const program of ["frc", "ftc"] as const) {
      const items = buildItems(parseAchievementConfig(null), { "perfect-trial-streak": perfectTrialStreakFact([s(1), s(2), s(3), s(4), s(5)], now) }, PROGRAMS[program].achievementMetrics);
      expect(items.find((i) => i.id === KING_OF_THE_HILL_ID)?.progress).toMatchObject({ earned: true });
    }
  });

  it("a team can recreate it through the website with the same measure", () => {
    const custom = { custom: [{ id: "hill-copy", name: "Hill Copy", description: "100% in Trial, 3 days.", icon: "sparkles", metric: "perfect-trial-streak", threshold: 3, scope: "all", hidden: false }] };
    for (const program of ["frc", "ftc"] as const) expect(validateConfigInput(custom, PROGRAMS[program].achievementMetrics).ok).toBe(true);
  });
});

describe("through the profile facts", () => {
  const me: TeamMember = { uid: "me", name: "me", email: "me@x.com", primaryRole: "match-scout", secondaryRoles: [], isAdmin: false, isOwner: false };
  const full = (id: string, day: number, o: Partial<PracticeSession> = {}): PracticeSession => ({
    id, teamId: "t", uid: "me", scoutName: "me", kind: "solo", seasonId: "reefscape", mode: "trial", difficulty: "medium", libraryMatchId: null, eventCode: null, alliance: "red", robots: [1, 2], status: "completed",
    completedRobots: [1, 2], entryIds: [], accuracy: 100, scoutedTotal: 0, penaltyPoints: 0, officialScore: 0, platform: "pc", flags: [], excluded: false, lobbyId: null, pairId: null,
    startedAt: at(day, 10), finishedAt: at(day, 11), matchType: null, matchNumber: null, allianceTeams: null, streamUrl: null, streamStartSec: null, streamEndSec: null, ...o,
  });
  const facts = (sessions: PracticeSession[]) => computeProfileStats({ uid: "me", members: [me], entries: [], libraryMatchesById: new Map(), attendance: [], assignedEventCodes: [], now, sessions }).achievementFacts;

  it("the days may be in different games, and the streak is counted from completed solo Trial sessions", () => {
    const f = facts([full("a", 1, { seasonId: "reefscape" }), full("b", 2, { seasonId: "rebuilt" }), full("c", 3, { seasonId: "charged_up" }), full("d", 4, { seasonId: "reefscape" }), full("e", 5, { seasonId: "rebuilt" })]);
    expect(f["perfect-trial-streak"]?.all).toEqual({ value: 5, samples: 5 });
  });

  it("a live session, an excluded one and a Competitive one do not count", () => {
    const f = facts([full("a", 1), full("b", 2, { kind: "live" }), full("c", 3, { excluded: true }), full("d", 4, { mode: "competitive" }), full("e", 5)]);
    expect(f["perfect-trial-streak"]?.all).toEqual({ value: 1, samples: 2 });
  });
});
