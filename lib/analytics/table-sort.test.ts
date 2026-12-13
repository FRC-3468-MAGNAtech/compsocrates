import { describe, expect, it } from "vitest";
import { sortTableRows } from "@/lib/analytics/table-sort";

type Row = { id: string; acc: number | null; matchType: "Qualification" | "Playoff"; matchNumber: number; scoutName: string; alliance?: "red" | "blue" | null };
const r = (id: string, acc: number | null, matchNumber: number, scoutName: string, alliance: Row["alliance"] = null, matchType: Row["matchType"] = "Qualification"): Row => ({ id, acc, matchType, matchNumber, scoutName, alliance });
const accuracy = { getValue: (x: Row) => x.acc };
const ids = (rows: Row[]) => rows.map((x) => x.id);

describe("sortTableRows (T-352)", () => {
  const rows = [r("a", 0.9, 12, "Zed", "blue"), r("b", 0.9, 3, "Amy", "blue"), r("c", 0.9, 3, "Bo", "red"), r("d", 0.8, 1, "Al"), r("e", null, 1, "Al"), r("f", 0.9, 3, "Abe", "red"), r("g", 0.9, 1, "X", null, "Playoff")];
  const tie = { allianceOf: (x: Row) => x.alliance };

  it("breaks accuracy ties by match, then alliance (red first), then scout name", () => {
    expect(ids(sortTableRows(rows, accuracy, "desc", tie))).toEqual(["f", "c", "b", "a", "g", "d", "e"]);
  });

  it("keeps the tie order the same when the direction flips, and missing values last", () => {
    expect(ids(sortTableRows(rows, accuracy, "asc", tie))).toEqual(["d", "f", "c", "b", "a", "g", "e"]);
  });

  it("sorts by the shown name and puts an unknown alliance after blue", () => {
    const named = sortTableRows([r("x", 1, 1, "Bea"), r("y", 1, 1, "Al", "blue"), r("z", 1, 1, "Cy", "blue")], accuracy, "asc", { ...tie, nameOf: (x) => (x.id === "z" ? "Aaron" : x.scoutName) });
    expect(ids(named)).toEqual(["z", "y", "x"]);
  });
});
