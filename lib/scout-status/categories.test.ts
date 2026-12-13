import { describe, expect, it } from "vitest";
import type { MatchType } from "@/lib/events/types";
import { compareByLevel, finalsMatchNumbers, levelMatchLabel } from "./categories";

const m = (matchType: MatchType, matchNumber: number, series?: number) => ({ matchType, matchNumber, ...(series !== undefined ? { series } : {}) });

describe("Assignments match levels (T-358, T-359)", () => {
  // an FTC bracket: series 1 to 5 are the bracket, series 6 is the best-of-3 Finals (games numbered 6, 7, 8 since T-360)
  const playoffs = [1, 2, 3, 4, 5].map((n) => m("Playoff", n, n)).concat([m("Playoff", 6, 6), m("Playoff", 7, 6), m("Playoff", 8, 6)]);
  const finals = finalsMatchNumbers(playoffs);

  it("labels bracket matches SF and only the final series F", () => {
    expect(levelMatchLabel(m("Playoff", 2), finals)).toBe("SF2");
    expect(levelMatchLabel(m("Playoff", 6), finals)).toBe("F6");
    expect(levelMatchLabel(m("Playoff", 8), finals)).toBe("F8");
    expect(levelMatchLabel(m("Qualification", 12), finals)).toBe("Q12");
    expect(levelMatchLabel(m("Practice", 3), finals)).toBe("P3");
  });

  it("orders by level first (P, Q, SF, F), then by number", () => {
    const rows = [m("Playoff", 7), m("Qualification", 2), m("Playoff", 1), m("Practice", 4), m("Qualification", 1), m("Playoff", 6), m("Practice", 1)];
    expect(rows.sort(compareByLevel(finals)).map((r) => levelMatchLabel(r, finals))).toEqual(["P1", "P4", "Q1", "Q2", "SF1", "F6", "F7"]);
  });

  it("without series data, the highest-numbered playoff match is the Finals", () => {
    const guess = finalsMatchNumbers([m("Playoff", 3), m("Playoff", 9)]);
    expect(levelMatchLabel(m("Playoff", 9), guess)).toBe("F9");
    expect(levelMatchLabel(m("Playoff", 3), guess)).toBe("SF3");
  });
});
