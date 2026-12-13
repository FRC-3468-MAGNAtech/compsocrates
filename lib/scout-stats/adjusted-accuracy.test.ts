import { describe, expect, it } from "vitest";
import type { ScoutEntry } from "@/lib/scout-entries";
import { accuracyRanges, allianceObservations, computeAdjustedAccuracy, type AllianceObservation } from "./adjusted-accuracy";

const a = (accuracy: number, ...scouts: string[]): AllianceObservation => ({ accuracy, scouts });

describe("T-355 Adjusted Real Event accuracy", () => {
  it("no alliances: no average and no figures", () => {
    expect(computeAdjustedAccuracy([])).toEqual({ average: null, byScout: new Map() });
  });

  it("a good scout paired with a weak partner is not dragged down to the shared alliance figure", () => {
    // ann scouts well with everyone; bob's alliances are poor with everyone; cat and dan are average
    const data = [a(0.8, "ann", "bob"), a(0.8, "ann", "bob"), a(0.95, "ann", "cat"), a(0.95, "ann", "dan"), a(0.7, "bob", "cat"), a(0.7, "bob", "dan"), a(0.85, "cat", "dan"), a(0.85, "cat", "dan")];
    const { byScout } = computeAdjustedAccuracy(data);
    // the plain average of ann's alliances is 0.875; with her weak partner allowed for she comes out higher, and above every other scout
    expect(byScout.get("ann")!).toBeGreaterThan(0.875);
    expect(byScout.get("bob")!).toBeLessThan(byScout.get("cat")!);
    expect(Math.max(...byScout.values())).toBe(byScout.get("ann"));
  });

  it("few alliances are pulled toward the average", () => {
    const base = [a(0.8, "x", "y"), a(0.8, "x", "y"), a(0.8, "y", "z"), a(0.8, "x", "z")];
    const one = computeAdjustedAccuracy([...base, a(0.2, "new", "x")]).byScout.get("new")!;
    const many = computeAdjustedAccuracy([...base, ...Array.from({ length: 8 }, () => a(0.2, "new", "x"))]).byScout.get("new")!;
    expect(one).toBeGreaterThan(many);
    expect(one).toBeGreaterThan(0.2);
  });

  it("stays within 0-100% and gives every scout on an alliance a figure", () => {
    const { byScout } = computeAdjustedAccuracy([a(1, "p", "q"), a(1, "p", "q"), a(0, "r", "s")]);
    expect([...byScout.keys()].sort()).toEqual(["p", "q", "r", "s"]);
    for (const v of byScout.values()) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it("is the same whatever order the alliances come in", () => {
    const data = [a(0.9, "a", "b"), a(0.6, "b", "c"), a(0.75, "c", "a"), a(0.8, "a", "d")];
    const one = computeAdjustedAccuracy(data).byScout;
    const two = computeAdjustedAccuracy([...data].reverse()).byScout;
    for (const [k, v] of one) expect(two.get(k)).toBeCloseTo(v, 9);
  });
});

describe("accuracy ranges", () => {
  it("counts the scout's alliances and the others' per range", () => {
    const rows = accuracyRanges([a(0.95, "me", "b"), a(1, "me", "c"), a(0.65, "me", "b"), a(0.85, "b", "c"), a(0.3, "b", "c")], "me");
    expect(rows.map((r) => [r.label, r.mine, r.others])).toEqual([
      ["90-100%", 2, 0],
      ["80-89%", 0, 1],
      ["70-79%", 0, 0],
      ["60-69%", 1, 0],
      ["Below 60%", 0, 1],
    ]);
    expect(rows[0].minePercent).toBeCloseTo(66.67, 1);
    expect(rows[1].othersPercent).toBe(50);
  });
});

describe("alliance grouping from entries", () => {
  const e = (id: string, uid: string, matchNumber: number, value: number, scoutedTotal = 40): ScoutEntry =>
    ({ id, uid, eventCode: "EVT", matchType: "Qualification", matchNumber, accuracy: { status: "complete", value, scoutedTotal, penaltyPoints: 0, officialScore: 50 } }) as ScoutEntry;

  it("entries of one alliance form one observation; the other alliance and unscored entries do not join it", () => {
    const groups = allianceObservations([
      e("1", "ann", 1, 0.8),
      e("2", "bob", 1, 0.8),
      e("3", "cat", 1, 0.8, 30), // same value, other alliance (different scouted total)
      { ...e("4", "dan", 1, 0.8), accuracy: null } as ScoutEntry,
      e("5", "", 2, 0.9),
    ]);
    expect(groups).toEqual([
      { accuracy: 0.8, scouts: ["ann", "bob"] },
      { accuracy: 0.8, scouts: ["cat"] },
      { accuracy: 0.9, scouts: ["unknown:5"] },
    ]);
  });
});
