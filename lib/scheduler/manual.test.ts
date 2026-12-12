import { describe, expect, it } from "vitest";
import { manualAssignmentProblem, slotCounts, suggestedSlot, withManualSlot } from "@/lib/scheduler/manual";
import { SLOT_IDS, type ScheduleSlot } from "@/lib/scheduler/types";

// T-333: match assignments added by hand when the schedule cannot be reached (or is only partly known).

const slot = (matchNumber: number, s: ScheduleSlot["slot"], teamNumber: number, scoutUid: string | null): ScheduleSlot => ({ matchType: "Qualification", matchNumber, slot: s, teamNumber, scoutUid });

describe("manualAssignmentProblem", () => {
  it("asks for a match, a team and a scout", () => {
    expect(manualAssignmentProblem({ matchNumber: null, teamNumber: 1111, scoutUid: "u" })).toBe("Enter the match number.");
    expect(manualAssignmentProblem({ matchNumber: 0, teamNumber: 1111, scoutUid: "u" })).toBe("Enter the match number.");
    expect(manualAssignmentProblem({ matchNumber: 3, teamNumber: null, scoutUid: "u" })).toBe("Enter the team number.");
    expect(manualAssignmentProblem({ matchNumber: 3, teamNumber: 1111, scoutUid: null })).toBe("Choose who scouts it.");
    expect(manualAssignmentProblem({ matchNumber: 3, teamNumber: 1111, scoutUid: "u" })).toBeNull();
  });
});

describe("suggestedSlot", () => {
  it("uses the team's own position when the schedule knows the match", () => {
    expect(suggestedSlot([], "Qualification", 4, 2222, { red: [1111, 2222], blue: [3333, 4444] })).toBe("red2");
    expect(suggestedSlot([], "Qualification", 4, 4444, { red: [1111, 2222], blue: [3333, 4444] })).toBe("blue2");
  });

  it("without a schedule, takes the first position of the match nobody holds", () => {
    expect(suggestedSlot([], "Qualification", 4, 9999, null)).toBe(SLOT_IDS[0]);
    expect(suggestedSlot([slot(4, SLOT_IDS[0], 1, "a")], "Qualification", 4, 9999, null)).toBe(SLOT_IDS[1]);
    // another match's positions do not count
    expect(suggestedSlot([slot(5, SLOT_IDS[0], 1, "a")], "Qualification", 4, 9999, null)).toBe(SLOT_IDS[0]);
  });
});

describe("withManualSlot", () => {
  const base = [slot(1, "red1", 1111, "a"), slot(1, "red2", 2222, "b"), slot(2, "red1", 1111, "a")];

  it("adds a slot for a match the schedule does not have", () => {
    const next = withManualSlot(base, { matchType: "Qualification", matchNumber: 9, teamNumber: 5555, scoutUid: "c", slot: "blue1" });
    expect(next).toHaveLength(4);
    expect(next).toContainEqual(slot(9, "blue1", 5555, "c"));
  });

  it("replaces the slot at the same position, and the same robot elsewhere in that match", () => {
    expect(withManualSlot(base, { matchType: "Qualification", matchNumber: 1, teamNumber: 7777, scoutUid: "c", slot: "red1" }).filter((s) => s.matchNumber === 1)).toEqual([slot(1, "red2", 2222, "b"), slot(1, "red1", 7777, "c")]);
    expect(withManualSlot(base, { matchType: "Qualification", matchNumber: 1, teamNumber: 2222, scoutUid: "c", slot: "blue1" }).filter((s) => s.matchNumber === 1)).toEqual([slot(1, "red1", 1111, "a"), slot(1, "blue1", 2222, "c")]);
  });

  it("saving the same assignment twice changes nothing", () => {
    const input = { matchType: "Qualification" as const, matchNumber: 9, teamNumber: 5555, scoutUid: "c", slot: "blue1" as const };
    const once = withManualSlot(base, input);
    expect(withManualSlot(once, input)).toEqual(once);
  });
});

describe("slotCounts", () => {
  it("counts each scout's slots and says whether they are within one", () => {
    expect(slotCounts([slot(1, "red1", 1, "a"), slot(2, "red1", 1, "a"), slot(1, "red2", 2, "b"), slot(1, "red3", 3, null)])).toEqual({ counts: { a: 2, b: 1 }, fair: true });
    expect(slotCounts([slot(1, "red1", 1, "a"), slot(2, "red1", 1, "a"), slot(3, "red1", 1, "a")]).fair).toBe(true);
    expect(slotCounts([slot(1, "red1", 1, "a"), slot(2, "red1", 1, "a"), slot(3, "red1", 1, "a"), slot(1, "red2", 2, "b")]).fair).toBe(false);
    expect(slotCounts([])).toEqual({ counts: {}, fair: true });
  });
});
