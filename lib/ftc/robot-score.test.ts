import { describe, expect, it } from "vitest";
import type { ScoutEntry } from "@/lib/scout-entries";
import type { AnalyticsEntry } from "@/lib/analytics/entries";
import { partnersFromMatches } from "@/lib/analytics/alliance-share";
import { buildTeamReliability } from "@/lib/analytics/performance-reliability";
import { buildAllTeamStats, robotScores } from "@/lib/analytics/team-stats";
import { buildKeyStats } from "@/lib/analytics/team-card";
import { allianceObjectives, formHasObjectives, roleShares, withRobotShares } from "@/lib/analytics/match-prediction";
import type { TacticalPrediction } from "@/lib/games/types";
import { getBuiltinForm } from "@/lib/forms/builtin";
import { DEFAULT_FTC_FORM_ID, FTC_GAME_FORMS } from "@/lib/ftc/games";

// T-357: a robot score per entry (own points plus its share of each alliance objective) behind every team figure, on the real BIOBUZZ form.

const form = FTC_GAME_FORMS[DEFAULT_FTC_FORM_ID];

function entry(id: string, teamNumber: number, matchNumber: number, values: Record<string, unknown>, score: { auto: number; teleop: number; endgame: number }): AnalyticsEntry {
  const base: ScoutEntry = {
    id,
    teamId: "t",
    uid: "u",
    source: "event",
    mode: null,
    formId: DEFAULT_FTC_FORM_ID,
    formVersion: 1,
    scoutName: "Scout",
    eventCode: "EVT1",
    matchType: "Qualification",
    matchNumber,
    teamNumber,
    values: values as ScoutEntry["values"],
    score: { ...score, total: score.auto + score.teleop + score.endgame } as ScoutEntry["score"],
    comments: "",
    submittedAt: `2026-01-01T00:00:0${matchNumber}.000Z`,
    excluded: false,
    autoFlags: [],
    manualFlags: [],
    accuracy: null,
    sessionId: null,
    libraryMatchId: null,
  };
  return { ...base, allianceAccuracy: null, isExcluded: false };
}

// Q1, red alliance 100 and 200. 100's scout held the hive role (2 teleop tips = 40), 200's the garden role (6 in the garden = 6).
// Balls into the hive: 100 put in 12, 200 put in 4, so the tips split 1.5 / 0.5 (30 / 10 points). Garden pushes: only 200 pushed (6), so it gets all 6.
const hiveScout = entry("a", 100, 1, { autoLeave: true, teleTipHive: 2, teleVolleys: [4, 4, 4], gardenPushes: [] }, { auto: 3, teleop: 40, endgame: 0 });
const gardenScout = entry("b", 200, 1, { gardenPollenNectar: 6, teleVolleys: [4], gardenPushes: [4, 2], endgamePark: true }, { auto: 0, teleop: 6, endgame: 5 });
const partnersOf = partnersFromMatches([{ eventCode: "EVT1", matchType: "Qualification", matchNumber: 1, red: { teams: [100, 200] }, blue: { teams: [300, 400] } }]);

describe("robot scores (T-357)", () => {
  it("swaps the recorded alliance points for each robot's share, so the role a scout held no longer decides the score", () => {
    const scores = robotScores([hiveScout, gardenScout], form, partnersOf);
    expect(scores.get("a")).toMatchObject({ auto: 3, teleop: 30, endgame: 0, total: 33, sharePoints: 30, alliancePoints: 46 });
    expect(scores.get("b")).toMatchObject({ auto: 0, teleop: 16, endgame: 5, total: 21, sharePoints: 16, alliancePoints: 46 });
    expect(scores.get("a")?.byField).toEqual({ teleTipHive: { sharePoints: 30, alliancePoints: 40 }, gardenPollenNectar: { sharePoints: 0, alliancePoints: 6 } });
    // the alliance's points are kept, only shared out
    expect(scores.get("a")!.total + scores.get("b")!.total).toBe(hiveScout.score.total + gardenScout.score.total);
  });

  it("splits evenly when the alliance value is known but nothing of who put what", () => {
    const a = entry("a", 100, 1, { teleTipHive: 2 }, { auto: 0, teleop: 40, endgame: 0 });
    const b = entry("b", 200, 1, {}, { auto: 0, teleop: 0, endgame: 0 });
    const scores = robotScores([a, b], form, partnersOf);
    expect(scores.get("a")?.total).toBe(20);
    expect(scores.get("b")?.total).toBe(20);
  });

  it("drops the recorded alliance points when the alliance is not known (no schedule)", () => {
    const scores = robotScores([hiveScout], form);
    expect(scores.get("a")).toMatchObject({ auto: 3, teleop: 0, total: 3, sharePoints: 0, alliancePoints: 0 });
  });

  it("is empty for a game without alliance objectives (the stored score is used)", () => {
    const frc = getBuiltinForm("rebuilt");
    expect(frc).not.toBeNull();
    expect(robotScores([hiveScout], frc!, partnersOf).size).toBe(0);
  });

  it("drives the team figures and each robot's share of its alliances' objective points", () => {
    const stats = buildAllTeamStats([hiveScout, gardenScout], form, new Map(), partnersOf);
    const t100 = stats.find((s) => s.teamNumber === 100)!;
    const t200 = stats.find((s) => s.teamNumber === 200)!;
    expect(t100).toMatchObject({ avgTotal: 33, avgAuto: 3, avgTeleop: 30, highTotal: 33 });
    expect(t200).toMatchObject({ avgTotal: 21, avgTeleop: 16, avgEndgame: 5 });
    expect(t100.allianceShare).toBeCloseTo((30 / 46) * 100, 6);
    expect(t100.matchesScouted[0]).toMatchObject({ total: 33, teleop: 30 });
    // the share row of the tips sits beside the alliance stat, with its percent of the alliance value
    expect(t100.fieldStats.teleTipHive__share).toMatchObject({ avg: 1.5, shareOfAlliance: 75 });
    expect(t200.fieldStats.gardenPollenNectar__share).toMatchObject({ avg: 6, shareOfAlliance: 100 });
  });

  it("gives Team Breakdown each robot's share of Hive (percent of the tips), Flower and Garden (T-373)", () => {
    const stats = buildAllTeamStats([hiveScout, gardenScout], form, new Map(), partnersOf);
    const card = buildKeyStats(stats.find((s) => s.teamNumber === 100)!, form);
    const hive = card.objectives.find((o) => o.element === "Hive");
    expect(hive).toMatchObject({ basis: "Tip Hive", avgPoints: 30, avgPercent: 75, matches: 1 });
    expect(card.objectives.find((o) => o.element === "Garden")).toMatchObject({ avgPoints: 0, avgPercent: 0, matches: 1 });
    expect(card.objectives.find((o) => o.element === "Flower")).toMatchObject({ avgPoints: null, matches: 0 }); // never recorded
    const other = buildKeyStats(stats.find((s) => s.teamNumber === 200)!, form);
    expect(other.objectives.find((o) => o.element === "Garden")).toMatchObject({ basis: "Garden points", avgPoints: 6, avgPercent: 100 });
    // the alliance's own counts are no longer listed as card counters
    expect(card.counters.some((c) => c.label.includes("Tip Hive"))).toBe(false);
  });

  it("feeds Performance and Reliability", () => {
    const scores = robotScores([hiveScout, gardenScout], form, partnersOf);
    const teams = buildTeamReliability([hiveScout, gardenScout], undefined, scores);
    expect(teams.find((t) => t.teamNumber === 100)?.avgScore).toBe(33);
    expect(teams.find((t) => t.teamNumber === 200)?.scores[0].score).toBe(21);
  });

  it("shares the flower objectives by what each robot placed", () => {
    const a = entry("a", 100, 1, { flowerPollenNectar: 4, flowerPlaced: [3, 0, 0, 0] }, { auto: 0, teleop: 8, endgame: 0 });
    const b = entry("b", 200, 1, { flowerPlaced: [1, 0, 0, 0] }, { auto: 0, teleop: 0, endgame: 0 });
    const scores = robotScores([a, b], form, partnersOf);
    expect(scores.get("a")?.teleop).toBe(6);
    expect(scores.get("b")?.teleop).toBe(2);
  });
});

describe("Match Prediction robot shares (T-374)", () => {
  const shape = { startingPosition: false, role: false, successLabel: null, objectives: [{ id: "hive", label: "Hive" }, { id: "garden", label: "Garden" }] };
  const prediction = (team: string, estimatedPoints: number): TacticalPrediction => ({ teamNumber: team, startingPosition: "", role: "Defense", climbProbability: 0, estimatedPoints, sampleSize: 1, confidenceTier: 85, objectives: { hive: 99, garden: 99 } });

  it("knows when the form's alliance roles are the prediction's objectives", () => {
    expect(formHasObjectives(form, shape)).toBe(true);
    expect(formHasObjectives(form, { ...shape, objectives: [{ id: "other", label: "Other" }] })).toBe(false);
  });

  it("gives each team its mean share of every role's objective, from the prediction's source", () => {
    const shares = roleShares([hiveScout, gardenScout], form, partnersOf, "combined");
    expect(shares.get("100")).toEqual({ hive: 30, garden: 0 });
    expect(shares.get("200")).toEqual({ hive: 10, garden: 6 });
    expect(roleShares([hiveScout, gardenScout], form, partnersOf, "practice").size).toBe(0);
  });

  it("adds the shares to each robot's estimate, and the alliance line adds the robots up", () => {
    const shares = roleShares([hiveScout, gardenScout], form, partnersOf, "official");
    const predictions = withRobotShares(new Map([["100", prediction("100", 3)], ["200", prediction("200", 5)]]), shares, shape);
    expect(predictions.get("100")).toMatchObject({ estimatedPoints: 33, objectives: { hive: 30, garden: 0 } });
    expect(predictions.get("200")).toMatchObject({ estimatedPoints: 21, objectives: { hive: 10, garden: 6 } });
    expect(allianceObjectives(["100", "200"], predictions, shape, "sum").map((o) => o.points)).toEqual([40, 6]);
  });
});
