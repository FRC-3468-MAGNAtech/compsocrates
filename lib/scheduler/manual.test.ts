import { describe, expect, it } from "vitest";
import { manualMatchProblem, manualMatchSlots, manualRowsFor, slotCounts, withManualMatch, withRowEdits, type ManualRow } from "@/lib/scheduler/manual";
import type { ScheduleSlot, SlotId } from "@/lib/scheduler/types";

// T-333 / T-334 / T-336: a whole match's assignments set by hand (team, scout and role per position), for a schedule that cannot be reached or is partly known.

const slot = (matchNumber: number, s: SlotId, teamNumber: number, scoutUid: string | null, role?: string): ScheduleSlot => ({ matchType: "Qualification", matchNumber, slot: s, teamNumber, scoutUid, ...(role ? { role } : {}) });
const row = (s: SlotId, teamNumber: number | null, scoutUid: string | null, role: string | null = null): ManualRow => ({ slot: s, teamNumber, scoutUid, role });
const TWO: SlotId[] = ["red1", "red2", "blue1", "blue2"];

describe("manualMatchProblem", () => {
  it("asks for the match number", () => {
    expect(manualMatchProblem({ matchNumber: null, rows: [] })).toBe("Enter the match number.");
    expect(manualMatchProblem({ matchNumber: 0, rows: [] })).toBe("Enter the match number.");
  });

  it("asks for the team of a position that has a scout", () => {
    expect(manualMatchProblem({ matchNumber: 3, rows: [row("red2", null, "u")] })).toBe("Red 2: enter the team number.");
  });

  it("refuses the same team in two positions", () => {
    expect(manualMatchProblem({ matchNumber: 3, rows: [row("red1", 1111, "a"), row("blue1", 1111, "b")] })).toBe("Team 1111 is in two positions.");
  });

  it("accepts a partly filled match, and an empty one (which clears it)", () => {
    expect(manualMatchProblem({ matchNumber: 3, rows: [row("red1", 1111, "a"), row("red2", 2222, null), row("blue1", null, null)] })).toBeNull();
    expect(manualMatchProblem({ matchNumber: 3, rows: [row("red1", null, null)] })).toBeNull();
  });
});

describe("manualMatchSlots / withManualMatch", () => {
  const input = { matchType: "Qualification" as const, matchNumber: 9, rows: [row("red1", 1111, "a", "hive"), row("red2", 2222, "b", "garden"), row("blue1", 3333, null), row("blue2", null, null)] };

  it("makes one slot per position with a team and a scout, with its role", () => {
    expect(manualMatchSlots(input)).toEqual([slot(9, "red1", 1111, "a", "hive"), slot(9, "red2", 2222, "b", "garden")]);
  });

  it("leaves the role out when none is chosen (never an undefined field)", () => {
    const [s] = manualMatchSlots({ ...input, rows: [row("red1", 1111, "a")] });
    expect("role" in s).toBe(false);
  });

  it("replaces only that match's assignments", () => {
    const before = [slot(9, "blue1", 5555, "c"), slot(10, "red1", 1111, "a")];
    expect(withManualMatch(before, input)).toEqual([slot(10, "red1", 1111, "a"), slot(9, "red1", 1111, "a", "hive"), slot(9, "red2", 2222, "b", "garden")]);
  });

  it("an empty match clears its assignments; saving twice changes nothing", () => {
    expect(withManualMatch([slot(9, "red1", 1, "a")], { ...input, rows: [] })).toEqual([]);
    const once = withManualMatch([], input);
    expect(withManualMatch(once, input)).toEqual(once);
  });
});

describe("manualRowsFor", () => {
  it("uses the program's positions (two per alliance on a two-robot program)", () => {
    expect(manualRowsFor([], "Qualification", 4, null, TWO).map((r) => r.slot)).toEqual(TWO);
  });

  it("starts from what is assigned, else the schedule's team for the position", () => {
    const rows = manualRowsFor([slot(4, "red2", 9999, "u", "hive")], "Qualification", 4, { red: [1111, 2222], blue: [3333, 4444] }, TWO);
    expect(rows).toEqual([row("red1", 1111, null), row("red2", 9999, "u", "hive"), row("blue1", 3333, null), row("blue2", 4444, null)]);
  });

  it("is empty for an unknown match", () => {
    expect(manualRowsFor([], "Qualification", null, null, TWO).every((r) => r.teamNumber === null && r.scoutUid === null)).toBe(true);
  });
});

describe("slotCounts", () => {
  it("counts each scout's slots and says whether they are within one", () => {
    expect(slotCounts([slot(1, "red1", 1, "a"), slot(2, "red1", 1, "a"), slot(1, "red2", 2, "b"), slot(1, "red3", 3, null)])).toEqual({ counts: { a: 2, b: 1 }, fair: true });
    expect(slotCounts([slot(1, "red1", 1, "a"), slot(2, "red1", 1, "a"), slot(3, "red1", 1, "a"), slot(1, "red2", 2, "b")]).fair).toBe(false);
    expect(slotCounts([])).toEqual({ counts: {}, fair: true });
  });
});

describe("withRowEdits (T-346: changing the match number keeps what was typed)", () => {
  const typed = { red1: { teamNumber: 111, scoutUid: "a" }, blue2: { role: "hive" } };

  it("keeps the typed fields when the match changes from no number to a number the schedule lacks", () => {
    const before = withRowEdits(manualRowsFor([], "Qualification", null, null, TWO), typed);
    const after = withRowEdits(manualRowsFor([], "Qualification", 7, null, TWO), typed);
    expect(after).toEqual(before);
    expect(after[0]).toEqual(row("red1", 111, "a"));
    expect(after[3]).toEqual(row("blue2", null, null, "hive"));
  });

  it("fills only the untouched fields from a scheduled match", () => {
    const rows = withRowEdits(manualRowsFor([], "Qualification", 7, { red: [1, 2], blue: [3, 4] }, TWO), typed);
    expect(rows.map((r) => r.teamNumber)).toEqual([111, 2, 3, 4]);
  });

  it("an explicit null (a field cleared on purpose) stays cleared", () => {
    const rows = withRowEdits(manualRowsFor([], "Qualification", 7, { red: [1, 2], blue: [3, 4] }, TWO), { red2: { teamNumber: null } });
    expect(rows[1].teamNumber).toBeNull();
  });

  it("no edits: the match's own rows", () => {
    const base = manualRowsFor([slot(7, "red1", 9, "z")], "Qualification", 7, null, TWO);
    expect(withRowEdits(base, {})).toEqual(base);
  });
});
