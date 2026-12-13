import { describe, expect, it } from "vitest";
import { assignedEventMatch } from "@/lib/scheduler/known-matches";
import { checkMatchPick } from "@/lib/scheduler/match-check";
import type { EventMatch } from "@/lib/events/types";
import type { ScheduleSlot } from "@/lib/scheduler/types";

const slot = (matchNumber: number, s: ScheduleSlot["slot"], teamNumber: number, scoutUid: string | null): ScheduleSlot => ({ matchType: "Qualification", matchNumber, slot: s, teamNumber, scoutUid });
const listed = (matchNumber: number, red: number[], blue: number[]): EventMatch => ({ ...assignedEventMatch("Qualification", matchNumber, { red, blue }), id: `Qualification-${matchNumber}` });

describe("checkMatchPick (T-348)", () => {
  const match = listed(12, [1, 2, 3], [4, 5, 6]);

  it("passes a robot in the match with no assignments", () => {
    expect(checkMatchPick({ match, teamNumber: 2, slots: [], uid: "me" })).toEqual([]);
  });

  it("flags a robot that is not in the match on the Match List", () => {
    expect(checkMatchPick({ match, teamNumber: 9, slots: [], uid: "me" })).toEqual(["Team 9 is not in Q12 on the Match List."]);
  });

  it("falls back to the assignments when the Match List lacks the match", () => {
    const slots = [slot(12, "red1", 1, "me"), slot(12, "blue1", 4, "other")];
    const typed: EventMatch = { ...assignedEventMatch("Qualification", 12, { red: [1], blue: [4] }), id: "Qualification-manual-12" };
    expect(checkMatchPick({ match: typed, teamNumber: 1, slots, uid: "me" })).toEqual([]);
    expect(checkMatchPick({ match: typed, teamNumber: 7, slots, uid: null })).toEqual(["Team 7 is not in Q12 in the assignments."]);
    expect(checkMatchPick({ match: assignedEventMatch("Qualification", 12, null), teamNumber: 7, slots: [], uid: "me" })).toEqual([]);
  });

  it("flags a scout on a robot other than their assigned one", () => {
    const slots = [slot(12, "red1", 1, "me"), slot(12, "red2", 2, "other")];
    expect(checkMatchPick({ match, teamNumber: 2, slots, uid: "me" })).toEqual(["You are assigned Team 1 in Q12, not Team 2."]);
    expect(checkMatchPick({ match, teamNumber: 1, slots, uid: "me" })).toEqual([]);
  });

  it("flags a robot assigned to another scout when the scout has none in the match", () => {
    const slots = [slot(12, "red2", 2, "other"), slot(12, "red3", 3, null)];
    expect(checkMatchPick({ match, teamNumber: 2, slots, uid: "me" })).toEqual(["Team 2 in Q12 is assigned to another scout."]);
    expect(checkMatchPick({ match, teamNumber: 3, slots, uid: "me" })).toEqual([]);
  });

  it("reports both problems together", () => {
    const slots = [slot(12, "red1", 1, "me")];
    expect(checkMatchPick({ match, teamNumber: 9, slots, uid: "me" })).toHaveLength(2);
  });
});
