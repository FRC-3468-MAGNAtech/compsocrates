import { describe, expect, it } from "vitest";
import type { TeamAssignmentsDoc, TeamAssignVersion } from "@/lib/team-assignments/model";
import { assignedEventCodes } from "./assigned-events";

const slot = (scoutUid: string | null) => ({ scoutUid });
const version = (teams: { teamNumber: number; scoutUids: string[] }[]): TeamAssignVersion => ({
  generatedBy: "lead",
  generatedAt: "2026-03-01T10:00:00.000Z",
  settings: { scoutUids: [], priorityTeams: [], priorityCoverage: 2, mode: "balanced-random", includeOurs: false, seed: 1 },
  teams: teams.map((t) => ({ ...t, locked: false })),
  counts: {},
  uneven: false,
  warning: null,
});
const doc = (eventCode: string, kind: "pit" | "teamStrategy", current: TeamAssignVersion | null, previous: TeamAssignVersion | null = null): TeamAssignmentsDoc => ({
  id: `t_${eventCode}_${kind}`,
  teamId: "t",
  eventCode,
  kind,
  current,
  previous,
});

describe("assignedEventCodes", () => {
  it("is empty without assignments", () => {
    expect(assignedEventCodes({ uid: "me", slotsByEvent: new Map(), teamDocs: [] })).toEqual([]);
  });

  it("counts an event where the member has a match slot", () => {
    const slotsByEvent = new Map([
      ["2026lake", [slot("peer"), slot("me")]],
      ["2026arli", [slot("peer")]],
    ]);
    expect(assignedEventCodes({ uid: "me", slotsByEvent, teamDocs: [] })).toEqual(["2026lake"]);
  });

  it("an empty slot does not count for anyone", () => {
    expect(assignedEventCodes({ uid: "me", slotsByEvent: new Map([["2026lake", [slot(null)]]]), teamDocs: [] })).toEqual([]);
  });

  it("counts an event where the member has a pit or team strategy team", () => {
    const teamDocs = [
      doc("2026lake", "pit", version([{ teamNumber: 254, scoutUids: ["me", "peer"] }])),
      doc("2026arli", "teamStrategy", version([{ teamNumber: 971, scoutUids: ["me"] }])),
      doc("2026a", "pit", version([{ teamNumber: 1, scoutUids: ["peer"] }])),
    ];
    expect(assignedEventCodes({ uid: "me", slotsByEvent: new Map(), teamDocs }).sort()).toEqual(["2026arli", "2026lake"]);
  });

  it("ignores a doc with no published version and the previous (undone) version", () => {
    const teamDocs = [doc("2026lake", "pit", null, version([{ teamNumber: 254, scoutUids: ["me"] }])), doc("2026arli", "pit", null)];
    expect(assignedEventCodes({ uid: "me", slotsByEvent: new Map(), teamDocs })).toEqual([]);
  });

  it("lists an event once when match, pit and team strategy all name the member", () => {
    const slotsByEvent = new Map([["2026lake", [slot("me")]]]);
    const teamDocs = [doc("2026lake", "pit", version([{ teamNumber: 254, scoutUids: ["me"] }])), doc("2026lake", "teamStrategy", version([{ teamNumber: 254, scoutUids: ["me"] }]))];
    expect(assignedEventCodes({ uid: "me", slotsByEvent, teamDocs })).toEqual(["2026lake"]);
  });
});
