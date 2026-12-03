import { describe, expect, it } from "vitest";
import { findRescoutRow, rescoutOutcome, rescoutSubmitPatch, rescoutTargetOf, type RescoutTarget } from "@/lib/analytics/rescout-flow";
import { groupRescouts, isSubmittedRescout, rescoutedTeamKeys, toRescout } from "@/lib/analytics/rescouts";
import type { MatchRow } from "@/lib/practice-match-rows";

const WHO = { teamId: "T1", uid: "u1" };
const stored = (over: Record<string, unknown> = {}) =>
  toRescout("r1", { teamId: "T1", scoutId: "u1", eventKey: "2026arli", eventName: "Arkansas", matchKey: "q12", matchLabel: "Qualification 12", alliance: "red", teamNumber: 254, game: "REBUILT", status: "pending", ...over });

describe("rescoutTargetOf (the stored request, not the URL)", () => {
  it("accepts the creator's pending request", () => {
    const r = rescoutTargetOf(stored(), WHO);
    expect(r).toEqual({ ok: true, target: { id: "r1", eventKey: "2026arli", eventName: "Arkansas", matchKey: "q12", alliance: "red", teamNumber: 254, game: "REBUILT" } });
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
const target: RescoutTarget = { id: "r1", eventKey: "2026arli", eventName: "", matchKey: "q12", alliance: "red", teamNumber: 254, game: "REBUILT" };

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

describe("rescoutOutcome and rescoutSubmitPatch", () => {
  it("records the robot's score and the official numbers but never an accuracy", () => {
    expect(rescoutOutcome({ robotScore: 31, official: { score: 100, penaltyPoints: 8 }, scoringEnabled: true })).toEqual({ accuracy: null, scoutedTotal: 31, officialScore: 100, penaltyPoints: 8 });
  });
  it("has no official numbers for an unscored alliance, and nothing at all with scoring off", () => {
    expect(rescoutOutcome({ robotScore: 31, official: { score: 0, penaltyPoints: 0, scoreKnown: false }, scoringEnabled: true })).toEqual({ accuracy: null, scoutedTotal: 31, officialScore: null, penaltyPoints: null });
    expect(rescoutOutcome({ robotScore: 31, official: { score: 100, penaltyPoints: 8 }, scoringEnabled: false })).toEqual({ accuracy: null, scoutedTotal: null, officialScore: null, penaltyPoints: null });
  });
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
    expect(group.totalScoutedScore).toBe(100); // 30 + 25 + 35 + 10 penalty points = 100
    expect(group.accuracy).toBe(100);
    // the robots are now marked as done in the Re-scout dialog (a perfect group is not offered again)
    expect(rescoutedTeamKeys(done, groups.values()).has("2026arli::q12::254")).toBe(true);
  });
});
