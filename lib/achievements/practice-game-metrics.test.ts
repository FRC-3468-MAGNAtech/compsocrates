import { describe, expect, it } from "vitest";
import { PROGRAMS } from "@/config/programs";
import type { PracticeSession } from "@/lib/practice-sessions";
import { computeProfileStats } from "@/lib/profile/stats";
import type { TeamMember } from "@/lib/team-members";
import { BUILTIN_ACHIEVEMENTS } from "./builtins";
import { effectiveAchievements, parseAchievementConfig, validateConfigInput } from "./config";
import { evaluate } from "./engine";
import { METRICS } from "./metrics";
import {
  PRACTICE_METRIC_IDS,
  PRACTICE_METRIC_IDS_BY_PROGRAM,
  PRACTICE_METRIC_SPECS,
  normalizeSeasonId,
  practiceAchievementId,
  practiceMetricFacts,
  type PracticeMetricId,
  type PracticeSessionFact,
} from "./practice-game-metrics";
import { buildItems, groupByCategory } from "./view";

const session = (o: Partial<PracticeSessionFact> = {}): PracticeSessionFact => ({ seasonId: "reefscape", mode: "trial", excluded: false, accuracy: 100, ...o });
const FRC = PROGRAMS.frc.achievementMetrics;
const FTC = PROGRAMS.ftc.achievementMetrics;
const ids = (program: typeof FRC) => effectiveAchievements(parseAchievementConfig(null), program).map((a) => a.def.id);
const practiceAchievementIds = (program: typeof FRC) => ids(program).filter((id) => id.startsWith("practice-perfect-"));

describe("practice accuracy metrics (T-044)", () => {
  it("there is one per game and per mode: 6 for the default program's three games, 2 for BIOBUZZ", () => {
    expect(PRACTICE_METRIC_IDS_BY_PROGRAM.frc).toHaveLength(6);
    expect(PRACTICE_METRIC_IDS_BY_PROGRAM.ftc).toEqual(["best-accuracy-biobuzz-trial", "best-accuracy-biobuzz-competitive"]);
    expect(PRACTICE_METRIC_IDS).toHaveLength(8);
    expect(new Set(PRACTICE_METRIC_IDS).size).toBe(8);
    for (const spec of PRACTICE_METRIC_SPECS) {
      expect(METRICS[spec.id]).toBe(spec.def);
      expect(spec.def).toMatchObject({ category: "Practice Scouting", unit: "%", seasonScope: false, usesSamples: false });
    }
  });

  it("each program offers its own games' practice measures and no other program's", () => {
    expect(FRC).toEqual(expect.arrayContaining([...PRACTICE_METRIC_IDS_BY_PROGRAM.frc]));
    expect(FRC).not.toContain("best-accuracy-biobuzz-trial");
    expect(FTC).toEqual(expect.arrayContaining([...PRACTICE_METRIC_IDS_BY_PROGRAM.ftc]));
    for (const id of PRACTICE_METRIC_IDS_BY_PROGRAM.frc) expect(FTC).not.toContain(id);
  });

  it("the built-in achievements: 6 are shown for the default program and 2 for BIOBUZZ, with the others left out (not 'Unavailable')", () => {
    expect(practiceAchievementIds(FRC)).toEqual([
      "practice-perfect-rebuilt-trial",
      "practice-perfect-rebuilt-competitive",
      "practice-perfect-reefscape-trial",
      "practice-perfect-reefscape-competitive",
      "practice-perfect-charged-up-trial",
      "practice-perfect-charged-up-competitive",
    ]);
    expect(practiceAchievementIds(FTC)).toEqual(["practice-perfect-biobuzz-trial", "practice-perfect-biobuzz-competitive"]);
    expect(effectiveAchievements(parseAchievementConfig(null), FTC).some((a) => a.unavailable)).toBe(false);
  });

  it("names are within the limit, the target is 100 and they are all-time", () => {
    const practice = BUILTIN_ACHIEVEMENTS.filter((d) => d.id.startsWith("practice-perfect-"));
    expect(practice).toHaveLength(8);
    for (const d of practice) {
      expect(d.name.length).toBeLessThanOrEqual(40);
      expect(d.description.length).toBeLessThanOrEqual(140);
      expect(d).toMatchObject({ threshold: 100, scope: "all", hidden: false });
    }
    expect(practice.find((d) => d.id === "practice-perfect-charged-up-competitive")?.name).toBe("100% CHARGED UP (Competitive)");
  });

  it("an achievement id follows the season id with hyphens", () => {
    expect(practiceAchievementId(PRACTICE_METRIC_SPECS.find((s) => s.id === "best-accuracy-charged_up-trial")!)).toBe("practice-perfect-charged-up-trial");
  });
});

describe("practiceMetricFacts", () => {
  const fact = (id: PracticeMetricId, sessions: PracticeSessionFact[]) => practiceMetricFacts(sessions)[id]!.all;

  it("is the best session of that game and mode, rounded to a whole percent", () => {
    expect(fact("best-accuracy-reefscape-trial", [session({ accuracy: 80 }), session({ accuracy: 92.4 }), session({ accuracy: 70 })])).toEqual({ value: 92, samples: 3 });
    expect(fact("best-accuracy-reefscape-trial", [session({ accuracy: 99.6 })]).value).toBe(100);
    expect(fact("best-accuracy-reefscape-trial", [session({ accuracy: 99.4 })]).value).toBe(99);
  });

  it("keeps modes and games apart", () => {
    const sessions = [session({ mode: "competitive", accuracy: 100 }), session({ seasonId: "rebuilt", accuracy: 90 })];
    expect(fact("best-accuracy-reefscape-trial", sessions)).toEqual({ value: null, samples: 0 });
    expect(fact("best-accuracy-reefscape-competitive", sessions).value).toBe(100);
    expect(fact("best-accuracy-rebuilt-trial", sessions).value).toBe(90);
    expect(fact("best-accuracy-biobuzz-trial", sessions).value).toBeNull();
  });

  it("skips excluded sessions, sessions without an accuracy and sessions without a mode; never turns missing into 0", () => {
    const f = fact("best-accuracy-reefscape-trial", [session({ excluded: true }), session({ accuracy: null }), session({ mode: null })]);
    expect(f).toEqual({ value: null, samples: 0 });
  });

  it("reads a stored game name in any of its spellings", () => {
    expect(normalizeSeasonId("CHARGED UP")).toBe("charged_up");
    expect(normalizeSeasonId(" Charged-Up ")).toBe("charged_up");
    expect(normalizeSeasonId(undefined)).toBe("");
    expect(fact("best-accuracy-charged_up-competitive", [session({ seasonId: "CHARGED UP", mode: "competitive", accuracy: 88 })]).value).toBe(88);
  });

  it("an empty history has a measurement for every metric, all with no data", () => {
    const facts = practiceMetricFacts([]);
    expect(Object.keys(facts)).toHaveLength(8);
    for (const id of PRACTICE_METRIC_IDS) expect(facts[id]).toEqual({ all: { value: null, samples: 0 }, season: null });
  });
});

describe("earning one", () => {
  const def = BUILTIN_ACHIEVEMENTS.find((d) => d.id === "practice-perfect-reefscape-trial")!;
  it("99 is not earned (97 of 100 shows progress), 100 is, and no session is no data", () => {
    expect(evaluate(def, practiceMetricFacts([session({ accuracy: 99.4 })]))).toMatchObject({ current: 99, earned: false, noData: false });
    expect(evaluate(def, practiceMetricFacts([session({ accuracy: 100 })]))).toMatchObject({ current: 100, earned: true });
    expect(evaluate(def, practiceMetricFacts([]))).toMatchObject({ earned: false, noData: true });
  });
});

describe("through the profile facts and the page items", () => {
  const me: TeamMember = { uid: "me", name: "me", email: "me@x.com", primaryRole: "match-scout", secondaryRoles: [], isAdmin: false, isOwner: false };
  const full = (id: string, o: Partial<PracticeSession>): PracticeSession => ({
    id, teamId: "t", uid: "me", scoutName: "me", kind: "solo", seasonId: "reefscape", mode: "trial", difficulty: "medium", libraryMatchId: null, eventCode: null, alliance: "red", robots: [1, 2], status: "completed",
    completedRobots: [1, 2], entryIds: [], accuracy: 100, scoutedTotal: 0, penaltyPoints: 0, officialScore: 0, platform: "pc", flags: [], excluded: false, lobbyId: null, pairId: null,
    startedAt: "2026-03-01T10:00:00.000Z", finishedAt: "2026-03-01T10:10:00.000Z", matchType: null, matchNumber: null, allianceTeams: null, streamUrl: null, streamStartSec: null, streamEndSec: null, ...o,
  });
  const facts = computeProfileStats({
    uid: "me", members: [me], entries: [], libraryMatchesById: new Map(), attendance: [], assignedEventCodes: [], now: new Date(2026, 5, 1),
    sessions: [full("a", {}), full("b", { mode: "competitive", seasonId: "rebuilt", accuracy: 91 }), full("c", { kind: "live" }), full("d", { seasonId: "biobuzz" })],
  }).achievementFacts;

  it("the facts carry every practice metric (live sessions are not counted, as for the other practice measures)", () => {
    expect(facts["best-accuracy-reefscape-trial"]?.all).toEqual({ value: 100, samples: 1 });
    expect(facts["best-accuracy-rebuilt-competitive"]?.all.value).toBe(91);
    expect(facts["best-accuracy-biobuzz-trial"]?.all.value).toBe(100);
    expect(facts["best-accuracy-charged_up-trial"]?.all.value).toBeNull();
  });

  it("the default program's page earns only its own game's achievement, and its Practice Scouting section lists 6", () => {
    const items = buildItems(parseAchievementConfig(null), facts, FRC);
    const section = groupByCategory(items).find((g) => g.category === "Practice Scouting")!;
    expect(section.items).toHaveLength(6);
    expect(section.items.filter((i) => i.progress.earned).map((i) => i.id)).toEqual(["practice-perfect-reefscape-trial"]);
    expect(items.map((i) => i.id)).not.toContain("practice-perfect-biobuzz-trial");
  });

  it("the BIOBUZZ page has its own section of 2", () => {
    const items = buildItems(parseAchievementConfig(null), facts, FTC);
    const section = groupByCategory(items).find((g) => g.category === "Practice Scouting")!;
    expect(section.items.map((i) => i.id)).toEqual(["practice-perfect-biobuzz-trial", "practice-perfect-biobuzz-competitive"]);
    expect(section.items.filter((i) => i.progress.earned)).toHaveLength(1);
  });
});

describe("recreating one through the website (custom achievements)", () => {
  const custom = (metric: string) => ({ custom: [{ id: "hot-streak-pro", name: "Reefscape Ace", description: "100% in a Trial.", icon: "target", metric, threshold: 100, scope: "all", hidden: false }] });
  it("a practice measure of the program's own game is accepted, another program's is refused, and a season scope is refused", () => {
    expect(validateConfigInput(custom("best-accuracy-reefscape-trial"), FRC).ok).toBe(true);
    expect(validateConfigInput(custom("best-accuracy-biobuzz-trial"), FRC)).toMatchObject({ ok: false, code: "metric_not_available" });
    expect(validateConfigInput(custom("best-accuracy-reefscape-trial"), FTC)).toMatchObject({ ok: false, code: "metric_not_available" });
    expect(validateConfigInput(custom("best-accuracy-biobuzz-competitive"), FTC).ok).toBe(true);
    const seasonScoped = { custom: [{ ...custom("best-accuracy-reefscape-trial").custom[0], scope: "season" }] };
    expect(validateConfigInput(seasonScoped, FRC)).toMatchObject({ ok: false, code: "invalid_scope" });
  });
});
