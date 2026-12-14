import { describe, expect, it } from "vitest";
import { PROGRAMS } from "@/config/programs";
import type { EventMatch } from "@/lib/events/types";
import { BRACKET_LAYOUTS, bracketSizeFor, qualificationTeamCount, slotsByNumber } from "./playoff-brackets";

// T-365: FTC sizes the playoff bracket by the number of teams (FTC Competition Manual 2026-2027, Table 13-2; brackets from Tables 13-3 to 13-6).

const match = (n: number, red: number[], blue: number[], scores: [number, number] | null = null): EventMatch => ({
  id: `Playoff-${n}`,
  matchNumber: n,
  type: "Playoff",
  description: null,
  series: n,
  played: scores !== null,
  redTeams: red,
  blueTeams: blue,
  redScore: scores?.[0] ?? null,
  blueScore: scores?.[1] ?? null,
  redPenaltyPoints: null,
  bluePenaltyPoints: null,
  startTime: null,
});

describe("bracket size", () => {
  const rule = PROGRAMS.ftc.event.playoffAlliances;
  it("follows Table 13-2 for FTC", () => {
    expect(bracketSizeFor(rule, 8)).toBe(2);
    expect(bracketSizeFor(rule, 10)).toBe(2);
    expect(bracketSizeFor(rule, 11)).toBe(4);
    expect(bracketSizeFor(rule, 20)).toBe(4);
    expect(bracketSizeFor(rule, 21)).toBe(6);
    expect(bracketSizeFor(rule, 40)).toBe(6);
    expect(bracketSizeFor(rule, 41)).toBe(8);
    expect(bracketSizeFor(rule, 90)).toBe(8);
  });
  it("is 8 without a rule (FRC) or before the team count is known", () => {
    expect(PROGRAMS.frc.event.playoffAlliances).toBeUndefined();
    expect(bracketSizeFor(undefined, 12)).toBe(8);
    expect(bracketSizeFor(rule, null)).toBe(8);
  });
  it("counts the teams in Qualification matches once each", () => {
    expect(qualificationTeamCount([match(1, [1, 2], [3, 4]), match(2, [1, 5], [6, 2])])).toBe(6);
  });
});

describe("layouts", () => {
  it("have the manual's match counts, with the last Finals match only if needed", () => {
    expect(BRACKET_LAYOUTS[2].slots.map((s) => s.id)).toEqual(["M1", "M2", "M3"]);
    expect(BRACKET_LAYOUTS[4].slots.map((s) => s.number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(BRACKET_LAYOUTS[6].slots).toHaveLength(11);
    expect(BRACKET_LAYOUTS[8].slots).toHaveLength(15);
    for (const layout of Object.values(BRACKET_LAYOUTS)) {
      expect(layout.slots.filter((s) => s.ghost)).toHaveLength(1);
      // every edge joins two slots of the layout
      const ids = new Set(layout.slots.map((s) => s.id));
      for (const [a, b] of layout.edges) expect(ids.has(a) && ids.has(b)).toBe(true);
    }
  });
  it("4 alliances: Table 13-4 pairings", () => {
    const at = (id: string) => BRACKET_LAYOUTS[4].slots.find((s) => s.id === id)!;
    expect([at("M1").redPlaceholder, at("M1").bluePlaceholder]).toEqual(["Alliance 1", "Alliance 4"]);
    expect([at("M2").redPlaceholder, at("M2").bluePlaceholder]).toEqual(["Alliance 2", "Alliance 3"]);
    expect([at("M3").side, at("M3").redPlaceholder, at("M3").bluePlaceholder]).toEqual(["lower", "Loser M1", "Loser M2"]);
    expect([at("M5").redPlaceholder, at("M5").bluePlaceholder]).toEqual(["Loser M4", "Winner M3"]);
    expect([at("M6").side, at("M6").redPlaceholder, at("M6").bluePlaceholder]).toEqual(["finals", "Winner M4", "Winner M5"]);
  });
  it("6 alliances: Alliances 1 and 2 start in Round 2 (Table 13-5)", () => {
    const at = (id: string) => BRACKET_LAYOUTS[6].slots.find((s) => s.id === id)!;
    expect([at("M1").redPlaceholder, at("M1").bluePlaceholder]).toEqual(["Alliance 4", "Alliance 5"]);
    expect([at("M3").redPlaceholder, at("M3").bluePlaceholder]).toEqual(["Alliance 1", "Winner M1"]);
    expect([at("M10").redPlaceholder, at("M10").bluePlaceholder]).toEqual(["Winner M7", "Winner M9"]);
  });
});

describe("placing matches", () => {
  it("puts each playoff match in the slot with its number and keeps any extra Finals game pickable", () => {
    const { slots, extra } = slotsByNumber(BRACKET_LAYOUTS[4], [match(1, [1, 2], [7, 8], [50, 40]), match(6, [1, 2], [3, 4]), match(8, [1, 2], [3, 4])]);
    expect(slots.M1.winner).toBe("red");
    expect(slots.M1.red?.teams).toEqual([1, 2]);
    expect(slots.M6.match?.matchNumber).toBe(6);
    expect(slots.M2).toBeUndefined();
    expect(extra.map((m) => m.matchNumber)).toEqual([8]);
  });
});
