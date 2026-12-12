import { describe, expect, it } from "vitest";
import { allianceRobotScores, computeAllianceAccuracy } from "@/lib/analytics/accuracy";
import { ALLIANCE_ROLE_KEY } from "@/lib/forms/alliance-role";
import { calculateScore } from "@/lib/forms/scoring";
import type { Form, FormValues } from "@/lib/forms/types";
import { FTC_BUILTIN_FORMS } from "@/lib/ftc/games";
import type { ScoutEntry } from "@/lib/scout-entries";

// T-354: BIOBUZZ alliance objectives (Tip Hive, Hive cell, Flower and Garden end state) count once per alliance in Real Event accuracy.

const form: Form = FTC_BUILTIN_FORMS.biobuzz;

function entry(id: string, teamNumber: number, values: FormValues, submittedAt: string): ScoutEntry {
  const s = calculateScore(form, values);
  return {
    id, teamId: "t", uid: "u", source: "event", mode: null, formId: "biobuzz", formVersion: 1, scoutName: "S", eventCode: "E", matchType: "Qualification", matchNumber: 3,
    teamNumber, values, score: { auto: s.auto, teleop: s.teleop, endgame: s.endgame, total: s.total }, comments: "", submittedAt, excluded: false,
    autoFlags: [], manualFlags: [], accuracy: null, sessionId: null, libraryMatchId: null,
  };
}

describe("allianceRobotScores (T-354)", () => {
  it("is a form with alliance roles", () => {
    expect(form).toBeDefined();
    expect(form.sections.some((s) => s.fields.some((f) => f.allianceRole === "hive"))).toBe(true);
  });

  it("leaves role-split entries unchanged: each alliance field is recorded once", () => {
    const a = entry("a", 100, { [ALLIANCE_ROLE_KEY]: "hive", teleTipHive: 2 }, "2026-12-12T10:00:00Z");
    const b = entry("b", 200, { [ALLIANCE_ROLE_KEY]: "garden", gardenPollenNectar: 10 }, "2026-12-12T10:01:00Z");
    expect(allianceRobotScores([a, b], form)).toEqual([a.score.total, b.score.total]);
  });

  it("counts Tip Hive once when two role-less scouts both recorded it (the higher value, ties to the oldest)", () => {
    const a = entry("a", 100, { teleTipHive: 2 }, "2026-12-12T10:00:00Z");
    const b = entry("b", 200, { teleTipHive: 2 }, "2026-12-12T10:01:00Z");
    expect(a.score.total).toBe(40);
    expect(allianceRobotScores([a, b], form)).toEqual([40, 0]);
    const c = entry("c", 200, { teleTipHive: 3 }, "2026-12-12T10:01:00Z");
    expect(allianceRobotScores([a, c], form)).toEqual([0, 60]);
  });

  it("prefers the entry scouted in that role", () => {
    const a = entry("a", 100, { teleTipHive: 3 }, "2026-12-12T10:00:00Z");
    const b = entry("b", 200, { [ALLIANCE_ROLE_KEY]: "hive", teleTipHive: 2 }, "2026-12-12T10:01:00Z");
    expect(allianceRobotScores([a, b], form)).toEqual([0, 40]);
  });

  it("brings accuracy back to 100% when the duplicated alliance points were the only error", () => {
    const a = entry("a", 100, { teleTipHive: 2 }, "2026-12-12T10:00:00Z");
    const b = entry("b", 200, { teleTipHive: 2 }, "2026-12-12T10:01:00Z");
    expect(computeAllianceAccuracy([100, 200], 40, 0, [a, b]).value).toBe(0); // 80 scouted against 40
    expect(computeAllianceAccuracy([100, 200], 40, 0, [a, b], form).value).toBe(1);
  });

  it("returns the stored totals without a form", () => {
    const a = entry("a", 100, { teleTipHive: 2 }, "2026-12-12T10:00:00Z");
    const b = entry("b", 200, { teleTipHive: 2 }, "2026-12-12T10:01:00Z");
    expect(allianceRobotScores([a, b])).toEqual([40, 40]);
  });
});
