import { describe, expect, it } from "vitest";
import { isUnstamped, planLegacyStamp, stampCounts, type FoundRow } from "./plan";

const row = (id: string, over: Record<string, unknown> = {}): FoundRow => ({ id, data: { scoutName: "Ada", scoutId: "u1", eventKey: "2026lake", matchId: "q1", teamId: "", ...over } });

describe("isUnstamped", () => {
  it("treats missing, null and blank as no team, anything else as a team", () => {
    expect(isUnstamped({})).toBe(true);
    expect(isUnstamped({ teamId: null })).toBe(true);
    expect(isUnstamped({ teamId: "  " })).toBe(true);
    expect(isUnstamped({ teamId: "T1" })).toBe(false);
  });
});

describe("planLegacyStamp", () => {
  it("stamps a row found for exactly one team with that team", () => {
    const plan = planLegacyStamp(new Map([["T1", [row("a"), row("b")]], ["T2", [row("c")]]]));
    expect(plan.stamp).toEqual([
      { id: "a", teamId: "T1" },
      { id: "b", teamId: "T1" },
      { id: "c", teamId: "T2" },
    ]);
    expect(plan.ambiguous).toEqual([]);
    expect(stampCounts(plan)).toEqual(new Map([["T1", 2], ["T2", 1]]));
  });

  it("leaves a row found for two teams alone and lists it with what identifies it", () => {
    const plan = planLegacyStamp(new Map([["T2", [row("shared"), row("own")]], ["T1", [row("shared")]]]));
    expect(plan.stamp).toEqual([{ id: "own", teamId: "T2" }]);
    expect(plan.ambiguous).toEqual([{ id: "shared", teamIds: ["T1", "T2"], scoutName: "Ada", scoutId: "u1", eventKey: "2026lake", matchId: "q1" }]);
  });

  it("counts a row once when one team finds it twice (by id and by name)", () => {
    const plan = planLegacyStamp(new Map([["T1", [row("a"), row("a")]]]));
    expect(plan.stamp).toEqual([{ id: "a", teamId: "T1" }]);
  });

  it("ignores rows that already name a team and finds under a blank team id", () => {
    const plan = planLegacyStamp(new Map([["T1", [row("done", { teamId: "T9" }), row("missing", { teamId: undefined })]], ["", [row("x")]]]));
    expect(plan.stamp).toEqual([{ id: "missing", teamId: "T1" }]);
    expect(plan.ambiguous).toEqual([]);
  });

  it("plans nothing when nothing is found", () => {
    expect(planLegacyStamp(new Map())).toEqual({ stamp: [], ambiguous: [] });
  });
});
