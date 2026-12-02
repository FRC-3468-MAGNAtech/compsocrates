import { describe, expect, it } from "vitest";
import type { AssignmentSettings, AssignmentsDoc } from "@/lib/assignments";
import type { ScheduleSlot } from "@/lib/scheduler/types";
import { slotsByEventFromDocs } from "./team-slots";

const slot = (matchNumber: number, scoutUid: string | null): ScheduleSlot => ({ matchType: "Qualification", matchNumber, slot: "red1", teamNumber: 100 + matchNumber, scoutUid });
const settings = (matchSource: AssignmentSettings["matchSource"]): AssignmentSettings => ({
  matchSource, seasonId: null, difficulty: null, rangesText: "", categories: [], pattern: "rotate-each-match", intervalSize: null, scoutUids: [], prioritizedTeams: [], seed: 1,
});
const doc = (eventCode: string, matchSource: AssignmentSettings["matchSource"] | null, slots: ScheduleSlot[] = []): AssignmentsDoc => ({
  id: `t_${eventCode}`,
  teamId: "t",
  eventCode,
  current: matchSource ? { generatedBy: "l", generatedAt: "x", settings: settings(matchSource), slots, counts: {}, fair: true, warning: null } : null,
  previous: null,
});

describe("slotsByEventFromDocs", () => {
  it("keys the published slots by event code", () => {
    const map = slotsByEventFromDocs([doc("EV1", "event", [slot(1, "a"), slot(2, "b")]), doc("EV2", "event", [slot(1, "a")])]);
    expect([...map.keys()]).toEqual(["EV1", "EV2"]);
    expect(map.get("EV1")).toHaveLength(2);
  });

  it("leaves out a doc with no published version and the practice-library and live sources", () => {
    const map = slotsByEventFromDocs([doc("EV1", null), doc("EV2", "practice", [slot(1, "a")]), doc("EV3", "live", [slot(1, "a")]), doc("EV4", "event", [slot(1, "a")])]);
    expect([...map.keys()]).toEqual(["EV4"]);
  });

  it("an empty list gives an empty map", () => {
    expect(slotsByEventFromDocs([]).size).toBe(0);
  });
});
