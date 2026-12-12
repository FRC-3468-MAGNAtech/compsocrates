import { describe, expect, it } from "vitest";
import { lastSeries, sequenceNumber } from "./match-numbering";

describe("FTC match numbering (T-360)", () => {
  it("qualification matches keep their match number", () => {
    expect(sequenceNumber("Qualification", { matchNumber: 12, series: 0 }, 0)).toBe(12);
  });

  it("bracket matches are numbered by series", () => {
    const rows = [1, 2, 3, 4, 5, 6].map((s) => ({ matchNumber: 1, series: s })).concat([{ matchNumber: 1, series: 7 }]);
    const final = lastSeries(rows);
    expect(rows.slice(0, 6).map((r) => sequenceNumber("Playoff", r, final))).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("the three games of the best-of-3 Finals get three different numbers; game 1 keeps the series number", () => {
    const rows = [...[1, 2, 3, 4, 5, 6].map((s) => ({ matchNumber: 1, series: s })), { matchNumber: 1, series: 7 }, { matchNumber: 2, series: 7 }, { matchNumber: 3, series: 7 }];
    const final = lastSeries(rows);
    const numbers = rows.map((r) => sequenceNumber("Playoff", r, final));
    expect(numbers.slice(6)).toEqual([7, 8, 9]);
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it("a replayed bracket match stays one match (not the last series)", () => {
    const rows = [{ matchNumber: 1, series: 3 }, { matchNumber: 2, series: 3 }, { matchNumber: 1, series: 7 }];
    expect(sequenceNumber("Playoff", rows[1], lastSeries(rows))).toBe(3);
  });

  it("an API row without a series falls back to its match number", () => {
    expect(sequenceNumber("Playoff", { matchNumber: 4, series: null }, 0)).toBe(4);
    expect(lastSeries([])).toBe(0);
  });
});
