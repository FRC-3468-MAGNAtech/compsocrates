import { describe, expect, it } from "vitest";
import { draftFor, draftStillOpen, parseDraft, type PracticeDraft } from "./practice-draft";

// T-323: the unfinished robot kept on this device.

const draft: PracticeDraft = {
  sessionId: "S1",
  seasonId: "2026",
  mode: "trial",
  difficulty: null,
  robotIndex: 1,
  robotCount: 2,
  teamNumber: 254,
  values: { autoPoints: 3 },
  notes: [],
  videoTime: 42.5,
  savedAt: "2026-12-13T20:00:00.000Z",
};

describe("parseDraft", () => {
  it("reads back what was stored", () => {
    expect(parseDraft(JSON.stringify(draft))).toEqual(draft);
  });
  it("ignores anything that is not a draft", () => {
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft("{broken")).toBeNull();
    expect(parseDraft(JSON.stringify({ ...draft, mode: null }))).toBeNull();
    expect(parseDraft(JSON.stringify({ ...draft, sessionId: "" }))).toBeNull();
    expect(parseDraft(JSON.stringify({ ...draft, values: [] }))).toBeNull();
  });
  it("never restores a negative video time", () => {
    expect(parseDraft(JSON.stringify({ ...draft, videoTime: -5 }))?.videoTime).toBe(0);
  });
});

describe("draftFor", () => {
  it("restores only for the same session and robot", () => {
    expect(draftFor(draft, { id: "S1", robotIndex: 1, teamNumber: 254 })).toBe(draft);
    expect(draftFor(draft, { id: "S2", robotIndex: 1, teamNumber: 254 })).toBeNull();
    expect(draftFor(draft, { id: "S1", robotIndex: 0, teamNumber: 254 })).toBeNull();
    expect(draftFor(draft, { id: "S1", robotIndex: 1, teamNumber: 1678 })).toBeNull();
    expect(draftFor(null, { id: "S1", robotIndex: 1, teamNumber: 254 })).toBeNull();
  });
});

describe("draftStillOpen", () => {
  it("only while the session is open and the draft's robot is the next one", () => {
    expect(draftStillOpen(draft, { status: "in-progress", completedRobots: [118] })).toBe(true);
    expect(draftStillOpen(draft, { status: "paused", completedRobots: [118] })).toBe(true);
    expect(draftStillOpen(draft, { status: "completed", completedRobots: [118, 254] })).toBe(false);
    expect(draftStillOpen(draft, { status: "in-progress", completedRobots: [118, 254] })).toBe(false);
    expect(draftStillOpen(draft, null)).toBe(false);
  });
});
