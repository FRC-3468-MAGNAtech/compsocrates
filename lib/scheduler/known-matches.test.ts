import { describe, expect, it } from "vitest";
import type { EventMatch } from "@/lib/events/types";
import type { ScheduleSlot } from "./types";
import { assignedEventMatch, knownTeamsFor, withAssignedInputs, withAssignedMatches, withKnownTeams } from "./known-matches";

const slot = (matchNumber: number, slot: ScheduleSlot["slot"], teamNumber: number, scoutUid: string | null = "u1", matchType: ScheduleSlot["matchType"] = "Qualification"): ScheduleSlot => ({ matchType, matchNumber, slot, teamNumber, scoutUid });

// A two-robot match assigned by hand (blue listed first and out of order on purpose)
const manual: ScheduleSlot[] = [slot(12, "blue2", 400), slot(12, "red2", 200), slot(12, "blue1", 300), slot(12, "red1", 100)];

const scheduled = (matchNumber: number, red: number[], blue: number[]): EventMatch => ({ ...assignedEventMatch("Qualification", matchNumber, { red, blue }), id: `Q${matchNumber}`, played: true, redScore: 10, blueScore: 20 });

describe("knownTeamsFor", () => {
  it("returns each alliance's teams in position order", () => {
    expect(knownTeamsFor(manual, "Qualification", 12)).toEqual({ red: [100, 200], blue: [300, 400] });
  });
  it("is null for a match nobody is assigned to, and per match type", () => {
    expect(knownTeamsFor(manual, "Qualification", 13)).toBeNull();
    expect(knownTeamsFor(manual, "Practice", 12)).toBeNull();
  });
  it("names a team once even if two rows share it (a sub-in copy)", () => {
    expect(knownTeamsFor([...manual, slot(12, "red1", 100, "u2")], "Qualification", 12)?.red).toEqual([100, 200]);
  });
});

describe("withKnownTeams", () => {
  it("fills a match with no teams from the assignments (T-337: the form's team picker gets the robots)", () => {
    const filled = withKnownTeams(assignedEventMatch("Qualification", 12, null), manual);
    expect(filled.redTeams).toEqual([100, 200]);
    expect(filled.blueTeams).toEqual([300, 400]);
  });
  it("never replaces the schedule's own teams", () => {
    const m = scheduled(12, [1, 2], [3, 4]);
    expect(withKnownTeams(m, manual)).toBe(m);
  });
  it("fills only the alliance the schedule lacks", () => {
    const m = scheduled(12, [1, 2], []);
    expect(withKnownTeams(m, manual)).toMatchObject({ redTeams: [1, 2], blueTeams: [300, 400] });
  });
});

describe("withAssignedMatches (T-340)", () => {
  it("adds an assigned match the schedule lacks, in match order, with its known teams", () => {
    const out = withAssignedMatches([scheduled(11, [1, 2], [3, 4]), scheduled(13, [5, 6], [7, 8])], manual, "Qualification");
    expect(out.map((m) => m.matchNumber)).toEqual([11, 12, 13]);
    expect(out[1]).toMatchObject({ id: "Qualification-assignment-12", played: false, redScore: null, redTeams: [100, 200], blueTeams: [300, 400] });
  });
  it("works with no schedule at all (the schedule cannot be reached)", () => {
    expect(withAssignedMatches([], manual, "Qualification").map((m) => m.matchNumber)).toEqual([12]);
    expect(withAssignedMatches([], manual, "Playoff")).toEqual([]);
  });
  it("does not duplicate a match the schedule has", () => {
    expect(withAssignedMatches([scheduled(12, [1, 2], [3, 4])], manual, "Qualification")).toHaveLength(1);
  });
});

describe("withAssignedInputs", () => {
  it("adds assigned matches the scheduler's inputs lack, so a Randomize keeps them", () => {
    const out = withAssignedInputs([{ matchType: "Qualification", matchNumber: 11, red: [1, 2], blue: [3, 4] }], manual);
    expect(out).toEqual([
      { matchType: "Qualification", matchNumber: 11, red: [1, 2], blue: [3, 4] },
      { matchType: "Qualification", matchNumber: 12, red: [100, 200], blue: [300, 400] },
    ]);
  });
  it("leaves out an alliance nobody named (no empty slots generated) and keeps the schedule's version of a match", () => {
    const redOnly = [slot(5, "red1", 10, "u1", "Practice")];
    expect(withAssignedInputs([], redOnly)).toEqual([{ matchType: "Practice", matchNumber: 5, red: [10], blue: null }]);
    expect(withAssignedInputs([{ matchType: "Qualification", matchNumber: 12, red: [1, 2], blue: [3, 4] }], manual)).toHaveLength(1);
  });
});
