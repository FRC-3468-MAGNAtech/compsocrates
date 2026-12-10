import { describe, expect, it } from "vitest";
import { accuracyCompareHref, rescoutAllianceWrites, rescoutFinishResult, rescoutRowsAfterFinish, type RescoutTarget } from "@/lib/analytics/rescout-flow";
import { buildMatchComparison, finishedRescouts, sessionOriginalEntries } from "@/lib/analytics/rescout-compare";
import { toRescout } from "@/lib/analytics/rescouts";
import { rebuiltEntry } from "@/lib/analytics/cs-test-fixtures";
import type { ScoutEntry } from "@/lib/scout-entries";

// T-254: a finished re-scout's result at once, and Accuracy Compare for a practice session's re-scout.

const target: RescoutTarget = {
  id: "r1",
  teamId: "T1",
  eventKey: "2026arli",
  eventName: "Arkansas",
  matchKey: "q5",
  matchLabel: "Qualification 5",
  alliance: "red",
  teamNumber: 254,
  game: "REBUILT",
  scoutId: "u1",
  scoutName: "Una",
  originalScouts: ["Ann"],
  originalScoutIds: ["a1"],
  originalAccuracy: 90,
  originalSessionId: "S0",
};

/** An entry of practice session `sessionId` for robot `team`, scouted by `uid`, scoring `total`. */
const practice = (id: string, team: number, sessionId: string, total: number, uid = "a1", submittedAt = "2026-03-01T10:00:00.000Z"): ScoutEntry =>
  ({
    id,
    teamId: "T1",
    uid,
    source: "practice",
    mode: "trial",
    formId: "rebuilt",
    formVersion: 1,
    scoutName: "Ann",
    eventCode: "2026arli",
    matchType: "Qualification",
    matchNumber: 5,
    teamNumber: team,
    score: { auto: 0, teleop: total, endgame: 0, total },
    comments: "",
    alliance: "red",
    submittedAt,
    excluded: false,
    autoFlags: [],
    manualFlags: [],
    accuracy: { status: "complete", value: 0.9, scoutedTotal: 0, penaltyPoints: 0, officialScore: 100 },
    sessionId,
    libraryMatchId: null,
  }) as ScoutEntry;

const finish = (t: RescoutTarget, scores: [number, number][]) =>
  rescoutRowsAfterFinish(
    t,
    rescoutAllianceWrites({ target: t, teams: scores.map(([team]) => team), robotScores: new Map(scores), officialScore: 100, penaltyPoints: 0, sessionId: "S9", scoringEnabled: true, now: 5000 })
  );

describe("rescoutRowsAfterFinish", () => {
  it("gives the anchor its target's fields and the written patch, and one request per other robot", () => {
    const rows = finish(target, [[254, 40], [971, 30], [1678, 30]]);
    expect(rows.map((r) => r.teamNumber)).toEqual([254, 971, 1678]);
    expect(rows[0]).toMatchObject({ id: "r1", teamId: "T1", eventName: "Arkansas", status: "submitted", practiceSessionId: "S9", scoutedScore: 40, originalAccuracy: 90, originalSessionId: "S0", scoutName: "Una" });
    expect(rows.every((r) => r.originalSessionId === "S0")).toBe(true);
  });
});

describe("rescoutFinishResult", () => {
  const session = [practice("p1", 254, "S0", 40), practice("p2", 971, "S0", 30), practice("p3", 1678, "S0", 30)];

  it("passes a practice re-scout that matches the session it verifies, with the same numbers as Accuracy Verification", () => {
    const result = rescoutFinishResult(target, finish(target, [[254, 40], [971, 30], [1678, 30]]), session, 3);
    expect(result.rescoutAccuracy).toBe(100);
    expect(result.check?.verdict.status).toBe("passed");
    expect(result.check?.verdict.similarity).toBe(100);
    expect(result.check?.verdict.robots.map((r) => [r.teamNumber, r.score, r.rescoutScore])).toEqual([
      [254, 40, 40],
      [971, 30, 30],
      [1678, 30, 30],
    ]);
  });

  it("fails one that disagrees with the session robot by robot", () => {
    const result = rescoutFinishResult(target, finish(target, [[254, 70], [971, 15], [1678, 15]]), session, 3);
    expect(result.check?.verdict.status).toBe("failed");
    expect(result.check?.verdict.suspects.length).toBeGreaterThan(0);
  });

  it("has the accuracy but no check for a real-event re-scout (its live entries are not read on the finish screen)", () => {
    const live = { ...target, originalSessionId: "" };
    const result = rescoutFinishResult(live, finish(live, [[254, 40], [971, 30], [1678, 30]]), [], 3);
    expect(result.rescoutAccuracy).toBe(100);
    expect(result.check).toBeNull();
  });
});

describe("accuracyCompareHref", () => {
  it("names the match and alliance, and the session for a practice re-scout", () => {
    expect(accuracyCompareHref({ ...target, originalSessionId: "" })).toBe("/analytics/accuracy-compare?eventKey=2026arli&matchKey=q5&alliance=red");
    expect(accuracyCompareHref(target)).toBe("/analytics/accuracy-compare?eventKey=2026arli&matchKey=q5&alliance=red&sessionId=S0");
  });
});

describe("Accuracy Compare for a practice session (T-254)", () => {
  const rescout = (id: string, team: number, extra: Record<string, unknown> = {}) =>
    toRescout(id, { eventKey: "2026arli", matchKey: "q5", alliance: "red", teamNumber: team, status: "submitted", practiceSessionId: "S9", scoutedScore: 40, officialScore: 130, submittedAt: 1000, ...extra });

  it("takes the earliest entry per robot of the session", () => {
    const map = sessionOriginalEntries([practice("late", 254, "S0", 1, "a1", "2026-03-02T00:00:00.000Z"), practice("early", 254, "S0", 1), practice("other", 254, "S1", 1)], "S0");
    expect(map.get(254)?.id).toBe("early");
    expect(map.size).toBe(1);
  });

  it("compares the session's entries with the re-scout, and keeps live re-scouts of the same match apart", () => {
    const entries = [
      rebuiltEntry("live", { team: "254", match: "q5", alliance: "red", autoFuel: 10 }),
      { ...rebuiltEntry("orig", { team: "254", match: "q5", practice: true, autoFuel: 10 }), sessionId: "S0" },
      { ...rebuiltEntry("exem", { team: "254", match: "q5", practice: true, autoFuel: 10 }), sessionId: "S9" },
    ];
    const rescouts = [rescout("p", 254, { originalSessionId: "S0" }), rescout("l", 254, { practiceSessionId: "S8" })];
    const practiceView = buildMatchComparison({ entries, rescouts, eventKey: "2026arli", matchKey: "q5", alliance: "red", sessionId: "S0" });
    expect(practiceView.teams.map((t) => [t.teamNumber, t.original?.id, t.exemplar?.id])).toEqual([[254, "orig", "exem"]]);
    expect(practiceView.teams[0].diff?.diffPercent).toBe(0);
    const liveView = buildMatchComparison({ entries, rescouts, eventKey: "2026arli", matchKey: "q5", alliance: "red" });
    expect(liveView.teams.map((t) => t.original?.id)).toEqual(["live"]);
  });

  it("lists the finished re-scouted alliances newest first, without deleted ones", () => {
    const rows = [
      rescout("a", 1, { submittedAt: 1000 }),
      rescout("b", 2, { submittedAt: 1000 }),
      rescout("c", 3, { submittedAt: 3000, matchKey: "q6" }),
      rescout("d", 4, { submittedAt: 3000, matchKey: "q6" }),
      rescout("e", 5, { submittedAt: 9000, matchKey: "q7", status: "deleted", practiceSessionId: "" }),
      rescout("f", 6, { submittedAt: 9000, matchKey: "q7", status: "deleted", practiceSessionId: "" }),
      rescout("g", 7, { submittedAt: 9000, matchKey: "q8" }),
    ];
    expect(finishedRescouts(rows, 2).map((g) => g.matchKey)).toEqual(["q6", "q5"]);
  });
});
