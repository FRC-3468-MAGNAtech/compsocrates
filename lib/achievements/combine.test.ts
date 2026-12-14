import { describe, expect, it } from "vitest";
import { PROGRAMS } from "@/config/programs";
import { EMPTY_ACHIEVEMENT_CONFIG, type AchievementConfig } from "./config";
import { EMPTY_BASIS, combineBases, combinedItems, factsFromBasis, itemsForProgram, streakNumbersFromBasis, type AchievementBasis, type BasisSession, type ProgramAchievementPart } from "./combine";
import { PRACTICE_METRIC_IDS_BY_PROGRAM, practiceAchievementId, PRACTICE_METRIC_SPECS } from "./practice-game-metrics";

// T-380: one Achievements page for both programs; an achievement both programs have counts the work of both (owner, 2026-12-13).

const NOW = new Date("2026-12-13T12:00:00");
const session = (day: string, accuracy: number | null, extra: Partial<BasisSession> = {}): BasisSession => ({ seasonId: "s", mode: "trial", excluded: false, accuracy, when: `2026-12-${day}T10:00:00`, ...extra });
const basis = (b: Partial<AchievementBasis>): AchievementBasis => ({ ...EMPTY_BASIS, ...b });
const value = (facts: ReturnType<typeof factsFromBasis>, id: keyof ReturnType<typeof factsFromBasis>) => facts[id]?.all.value ?? null;

const frcMetrics = PROGRAMS.frc.achievementMetrics;
const ftcMetrics = PROGRAMS.ftc.achievementMetrics;
const ON_PAGE = [
  { program: "frc" as const, metrics: frcMetrics },
  { program: "ftc" as const, metrics: ftcMetrics },
];
const part = (program: "frc" | "ftc", b: AchievementBasis, config: AchievementConfig = EMPTY_ACHIEVEMENT_CONFIG): ProgramAchievementPart => ({ program, config, metrics: PROGRAMS[program].achievementMetrics, basis: b });

describe("combineBases and factsFromBasis", () => {
  const frc = basis({ sessions: [session("01", 80), session("02", 100)], attended: 2, seasonAttended: 1, entries: 10, seasonEntries: 4, perfectEntries: 1, excellentCategories: ["trial"] });
  const ftc = basis({ sessions: [session("03", 90), session("05", null)], attended: 1, seasonAttended: null, entries: 5, seasonEntries: 5, perfectEntries: 2, excellentCategories: ["trial", "real-event"] });

  it("one program is returned unchanged", () => {
    expect(combineBases([frc])).toBe(frc);
    expect(combineBases([])).toEqual(EMPTY_BASIS);
  });

  it("adds counts, joins categories, and keeps a season null only when every program has none", () => {
    const both = factsFromBasis(combineBases([frc, ftc]), NOW);
    expect(value(both, "practice-sessions")).toBe(4);
    expect(value(both, "events-attended")).toBe(3);
    expect(both["events-attended"]?.season?.value).toBe(1);
    expect(value(both, "scout-entries")).toBe(15);
    expect(both["scout-entries"]?.season?.value).toBe(9);
    expect(value(both, "perfect-entries")).toBe(3);
    // Trial at Excellent in either program is one Trial.
    expect(value(both, "excellent-categories")).toBe(2);
    expect(factsFromBasis(combineBases([basis({}), basis({})]))["events-attended"]?.season).toBeNull();
  });

  it("measures accuracy over every session, skipping ones without an accuracy", () => {
    const both = factsFromBasis(combineBases([frc, ftc]), NOW);
    expect(value(both, "best-accuracy")).toBe(100);
    expect(value(both, "average-accuracy")).toBe(90);
    expect(both["average-accuracy"]?.all.samples).toBe(3);
  });

  it("a streak runs across programs (FRC on the 1st and 2nd, FTC on the 3rd)", () => {
    const combined = combineBases([frc, ftc]);
    expect(value(factsFromBasis(frc, NOW), "longest-streak")).toBe(2);
    expect(value(factsFromBasis(combined, NOW), "longest-streak")).toBe(3);
    expect(streakNumbersFromBasis(combined, NOW).practice.longest).toBe(3);
  });

  it("the 100% Trial streak counts perfect Trial days of both programs", () => {
    const a = basis({ sessions: [session("10", 100), session("11", 100)] });
    const b = basis({ sessions: [session("12", 100), session("13", 100, { mode: "competitive" })] });
    expect(value(factsFromBasis(combineBases([a, b]), NOW), "perfect-trial-streak")).toBe(3);
    expect(streakNumbersFromBasis(combineBases([a, b]), NOW).perfectTrial).toEqual({ current: 3, longest: 3 });
  });
});

describe("combinedItems", () => {
  const frcWork = basis({ sessions: Array.from({ length: 6 }, (_, i) => session(`0${i + 1}`, 70)) });
  const ftcWork = basis({ sessions: Array.from({ length: 5 }, (_, i) => session(`2${i}`, 70)) });

  it("tags a shared built-in with every program that offers it, even before the other program is loaded", () => {
    const items = combinedItems([part("frc", frcWork)], ON_PAGE, NOW);
    const ten = items.find((i) => i.id === "ten-sessions");
    expect(ten?.programs).toEqual(["frc", "ftc"]);
    expect(ten?.progress.current).toBe(6);
  });

  it("counts both programs' work on a shared built-in once both are loaded", () => {
    const items = combinedItems([part("frc", frcWork), part("ftc", ftcWork)], ON_PAGE, NOW);
    const ten = items.find((i) => i.id === "ten-sessions");
    expect(ten?.progress).toMatchObject({ current: 11, earned: true });
    expect(items.filter((i) => i.id === "ten-sessions")).toHaveLength(1);
  });

  it("a game's built-in belongs only to the program that has the game", () => {
    const ftcGame = PRACTICE_METRIC_SPECS.find((s) => PRACTICE_METRIC_IDS_BY_PROGRAM.ftc.includes(s.id))!;
    const items = combinedItems([part("frc", frcWork), part("ftc", ftcWork)], ON_PAGE, NOW);
    expect(items.find((i) => i.id === practiceAchievementId(ftcGame))?.programs).toEqual(["ftc"]);
  });

  it("a team's custom achievement stays in its program and counts only that program's work", () => {
    const config: AchievementConfig = { ...EMPTY_ACHIEVEMENT_CONFIG, custom: [{ id: "eight", name: "Eight", description: "", icon: "flag", metric: "practice-sessions", threshold: 8, scope: "all", hidden: false }] };
    const items = combinedItems([part("frc", frcWork), part("ftc", ftcWork, config)], ON_PAGE, NOW);
    const custom = items.find((i) => i.id === "ftc:eight");
    expect(custom?.programs).toEqual(["ftc"]);
    expect(custom?.progress.current).toBe(5);
  });

  it("a built-in a loaded program's team hid loses that program's tag; the page program's name wins", () => {
    const hidden: AchievementConfig = { ...EMPTY_ACHIEVEMENT_CONFIG, overrides: { "first-session": { hidden: true } } };
    const renamed: AchievementConfig = { ...EMPTY_ACHIEVEMENT_CONFIG, overrides: { "first-session": { name: "Day One" } } };
    const items = combinedItems([part("ftc", ftcWork, renamed), part("frc", frcWork, hidden)], ON_PAGE, NOW);
    const first = items.find((i) => i.id === "first-session");
    expect(first?.programs).toEqual(["ftc"]);
    expect(first?.def.name).toBe("Day One");
    expect(combinedItems([part("frc", frcWork, hidden), part("ftc", ftcWork, hidden)], ON_PAGE, NOW).some((i) => i.id === "first-session")).toBe(false);
  });

  it("the filter keeps one program's achievements (shared ones included), or all", () => {
    const items = combinedItems([part("frc", frcWork), part("ftc", ftcWork)], ON_PAGE, NOW);
    const ftcOnly = itemsForProgram(items, "ftc");
    expect(ftcOnly.every((i) => i.programs.includes("ftc"))).toBe(true);
    expect(ftcOnly.some((i) => i.id === "ten-sessions")).toBe(true);
    expect(itemsForProgram(items, null)).toHaveLength(items.length);
    expect(itemsForProgram(items, "frc").length).toBeLessThan(items.length);
  });
});
