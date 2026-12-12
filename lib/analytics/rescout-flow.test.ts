import { describe, expect, it } from "vitest";
import { findRescoutRow, rescoutAllianceWrites, rescoutRobotRequestId, rescoutSubmitPatch, rescoutTargetOf, type RescoutTarget } from "@/lib/analytics/rescout-flow";
import { groupRescouts, isSubmittedRescout, toRescout } from "@/lib/analytics/rescouts";
import type { MatchRow } from "@/lib/practice-match-rows";

const WHO = { teamId: "T1", uid: "u1" };
const stored = (over: Record<string, unknown> = {}) =>
  toRescout("r1", { teamId: "T1", scoutId: "u1", scoutName: "Una", originalScouts: ["Ann", "Bo"], originalScoutIds: ["a1", "b2"], originalAccuracy: 92, eventKey: "2026arli", eventName: "Arkansas", matchKey: "q12", matchLabel: "Qualification 12", alliance: "red", teamNumber: 254, game: "REBUILT", status: "pending", ...over });

describe("rescoutTargetOf (the stored request, not the URL)", () => {
  it("accepts the creator's pending request", () => {
    const r = rescoutTargetOf(stored(), WHO);
    expect(r).toEqual({
      ok: true,
      target: {
        id: "r1",
        teamId: "T1",
        eventKey: "2026arli",
        eventName: "Arkansas",
        matchKey: "q12",
        matchLabel: "Qualification 12",
        alliance: "red",
        teamNumber: 254,
        game: "REBUILT",
        scoutId: "u1",
        scoutName: "Una",
        originalScouts: ["Ann", "Bo"],
        originalScoutIds: ["a1", "b2"],
        originalAccuracy: 92,
        originalSessionId: "",
      },
    });
  });
  it("normalizes a long match key and falls back to the label", () => {
    const r = rescoutTargetOf(stored({ matchKey: "", matchLabel: "q7" }), WHO);
    expect(r.ok && r.target.matchKey).toBe("q7");
  });
  it("refuses a missing, deleted, other-team, someone else's, submitted or incomplete request", () => {
    expect(rescoutTargetOf(null, WHO)).toEqual({ ok: false, reason: "missing" });
    expect(rescoutTargetOf(stored({ status: "deleted" }), WHO)).toEqual({ ok: false, reason: "missing" });
    expect(rescoutTargetOf(stored({ teamId: "T2" }), WHO)).toEqual({ ok: false, reason: "other-team" });
    expect(rescoutTargetOf(stored({ scoutId: "u2" }), WHO)).toEqual({ ok: false, reason: "not-yours" });
    expect(rescoutTargetOf(stored({ status: "submitted" }), WHO)).toEqual({ ok: false, reason: "done" });
    expect(rescoutTargetOf(stored({ practiceSessionId: "s1" }), WHO)).toEqual({ ok: false, reason: "done" });
    expect(rescoutTargetOf(stored({ teamNumber: 0 }), WHO)).toEqual({ ok: false, reason: "invalid" });
    expect(rescoutTargetOf(stored({ matchKey: "", matchLabel: "" }), WHO)).toEqual({ ok: false, reason: "invalid" });
    expect(rescoutTargetOf(stored({ alliance: "green" }), WHO)).toEqual({ ok: false, reason: "invalid" });
  });
});

const row = (over: Partial<MatchRow>): MatchRow => ({
  libraryMatchId: "2026arli_Q12",
  eventCode: "2026arli",
  matchType: "Qualification",
  matchNumber: 12,
  alliance: "red",
  teams: [254, 971, 1678],
  difficulty: "easy",
  hasVideo: true,
  status: "fresh",
  byYou: false,
  ...over,
});
const target: RescoutTarget = {
  id: "r1",
  teamId: "T1",
  eventKey: "2026arli",
  eventName: "Arkansas",
  matchKey: "q12",
  matchLabel: "Qualification 12",
  alliance: "red",
  teamNumber: 254,
  game: "REBUILT",
  scoutId: "u1",
  scoutName: "Una",
  originalScouts: ["Ann", "Bo"],
  originalScoutIds: ["a1", "b2"],
  originalAccuracy: 92,
  originalSessionId: "",
};

describe("findRescoutRow", () => {
  it("finds the alliance of the match that lists the robot", () => {
    const rows = [row({ alliance: "blue", teams: [1, 2, 3] }), row({}), row({ matchNumber: 13, libraryMatchId: "2026arli_Q13" })];
    expect(findRescoutRow(rows, target)).toBe(rows[1]);
  });
  it("matches an aliased event spelling and ignores another event, match type or robot", () => {
    expect(findRescoutRow([row({ eventCode: "2026ARLI" })], target)).not.toBeNull();
    expect(findRescoutRow([row({ eventCode: "2026lake" })], target)).toBeNull();
    expect(findRescoutRow([row({ matchType: "Playoff" })], target)).toBeNull();
    expect(findRescoutRow([row({ teams: [1, 2, 3] })], target)).toBeNull();
    expect(findRescoutRow([], target)).toBeNull();
  });
});

describe("a whole-alliance re-scout (T-042)", () => {
  const base = { target, teams: [254, 971, 1678], sessionId: "s1", scoringEnabled: true, officialScore: 100, penaltyPoints: 10, now: 5000 };
  const scores = new Map([[254, 30], [971, 25], [1678, 35]]);

  it("updates the anchor request and writes one more for each other robot, with the same session and official numbers", () => {
    const w = rescoutAllianceWrites({ ...base, robotScores: scores });
    expect(w.anchor).toMatchObject({ status: "submitted", practiceSessionId: "s1", teamNumber: 254, scoutedScore: 30, officialScore: 100, penaltyPoints: 10, alliance: "red", matchKey: "q12", submittedAt: 5000 });
    expect(w.others.map((o) => o.id)).toEqual([rescoutRobotRequestId("r1", 971), rescoutRobotRequestId("r1", 1678)]);
    expect(w.others.map((o) => o.data.teamNumber)).toEqual([971, 1678]);
    expect(w.others.map((o) => o.data.scoutedScore)).toEqual([25, 35]);
    for (const o of w.others) {
      expect(o.data).toMatchObject({ teamId: "T1", eventKey: "2026arli", eventName: "Arkansas", matchLabel: "Qualification 12", game: "REBUILT", scoutId: "u1", scoutName: "Una", originalScouts: ["Ann", "Bo"], originalScoutIds: ["a1", "b2"], originalAccuracy: 92, status: "submitted", practiceSessionId: "s1", officialScore: 100, penaltyPoints: 10, accuracy: null, criticalFlag: false, createdAt: 5000 });
    }
  });

  it("the written requests make a complete alliance with its accuracy (the downstream rules are unchanged)", () => {
    const w = rescoutAllianceWrites({ ...base, robotScores: scores });
    const rows = [
      toRescout("r1", { teamId: "T1", scoutId: "u1", eventKey: "2026arli", ...w.anchor }),
      ...w.others.map((o) => toRescout(o.id, o.data)),
    ];
    expect(rows.every(isSubmittedRescout)).toBe(true);
    const group = [...groupRescouts(rows, 3).values()][0];
    expect(group.complete).toBe(true);
    expect(group.totalScoutedScore).toBe(100); // 30 + 25 + 35 + 10 penalty points
    expect(group.accuracy).toBe(100);
  });

  it("an anchor that is not the first robot is still the updated one; a repeated team is written once; the anchor is never written twice", () => {
    const w = rescoutAllianceWrites({ ...base, target: { ...target, teamNumber: 971 }, teams: [254, 971, 1678, 254], robotScores: scores });
    expect(w.anchor.teamNumber).toBe(971);
    expect(w.others.map((o) => o.data.teamNumber)).toEqual([254, 1678]);
  });

  it("unknown official numbers stay null on every row, and scoring off leaves every score null", () => {
    const unknown = rescoutAllianceWrites({ ...base, robotScores: scores, officialScore: null, penaltyPoints: null });
    expect([unknown.anchor, ...unknown.others.map((o) => o.data)].every((r) => r.officialScore === null && r.penaltyPoints === null)).toBe(true);
    const off = rescoutAllianceWrites({ ...base, robotScores: scores, scoringEnabled: false });
    expect([off.anchor, ...off.others.map((o) => o.data)].every((r) => r.scoutedScore === null)).toBe(true);
    const partial = rescoutAllianceWrites({ ...base, robotScores: new Map([[254, 30]]) });
    expect(partial.others.map((o) => o.data.scoutedScore)).toEqual([null, null]);
  });

  it("finishing the same session twice rewrites the same request ids", () => {
    const first = rescoutAllianceWrites({ ...base, robotScores: scores }).others.map((o) => o.id);
    const again = rescoutAllianceWrites({ ...base, robotScores: scores, now: 9000 }).others.map((o) => o.id);
    expect(again).toEqual(first);
  });

  it("T-198: a practice re-scout copies the session it verifies onto every robot's request; a live one writes no such field", () => {
    const practice = rescoutAllianceWrites({ ...base, target: { ...target, originalSessionId: "ps9" }, robotScores: scores });
    expect(practice.others.every((o) => o.data.originalSessionId === "ps9")).toBe(true);
    expect(rescoutAllianceWrites({ ...base, robotScores: scores }).others.some((o) => "originalSessionId" in o.data)).toBe(false);
    expect(rescoutTargetOf(stored({ originalSessionId: "ps9" }), WHO)).toMatchObject({ ok: true, target: { originalSessionId: "ps9" } });
  });
});

describe("rescoutSubmitPatch", () => {
  it("a submitted request counts as re-scouted and three of them make a complete alliance with an accuracy", () => {
    const patch = (team: number, score: number) =>
      rescoutSubmitPatch({ sessionId: `s${team}`, robotScore: score, officialScore: 100, penaltyPoints: 10, target: { matchKey: "q12", teamNumber: team, alliance: "red" }, now: 5000 });
    const pending = stored();
    expect(isSubmittedRescout(pending)).toBe(false);
    const done = [254, 971, 1678].map((team, i) => toRescout(`r${i}`, { teamId: "T1", scoutId: "u1", eventKey: "2026arli", ...patch(team, [30, 25, 35][i]) }));
    expect(done.every(isSubmittedRescout)).toBe(true);
    const groups = groupRescouts(done, 3);
    const group = [...groups.values()][0];
    expect(group.complete).toBe(true);
    expect(group.totalScoutedScore).toBe(100);
    expect(group.accuracy).toBe(100);
  });
});
