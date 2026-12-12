import { describe, expect, it } from "vitest";
import type { EventMatch } from "@/lib/events/types";
import {
  handScoreKey,
  handScoreProblem,
  handScoreUse,
  officialScoresDocId,
  parseHandScores,
  removeHandScore,
  setHandScoreExcluded,
  upsertHandScore,
  withHandScores,
  type HandScore,
  type HandScoreInput,
} from "./official-scores";

const input = (over: Partial<HandScoreInput> = {}): HandScoreInput => ({ matchType: "Qualification", matchNumber: 12, redTeams: [1, 2], blueTeams: [3, 4], redScore: 40, blueScore: 30, redPenaltyPoints: null, bluePenaltyPoints: null, ...over });
const score = (over: Partial<HandScore> = {}): HandScore => ({ ...input(), excluded: false, enteredBy: "admin", enteredAt: "2026-12-12T00:00:00.000Z", ...over });
const api = (over: Partial<EventMatch> = {}): EventMatch => ({ id: "Q12", matchNumber: 12, type: "Qualification", description: null, series: null, played: false, redTeams: [1, 2], blueTeams: [3, 4], redScore: null, blueScore: null, redPenaltyPoints: null, bluePenaltyPoints: null, startTime: null, ...over });

describe("handScoreProblem", () => {
  it("accepts a complete score, with or without penalty points", () => {
    expect(handScoreProblem(input(), 2)).toBeNull();
    expect(handScoreProblem(input({ redPenaltyPoints: 5, bluePenaltyPoints: 0 }), 2)).toBeNull();
  });
  it.each([
    [input({ matchNumber: 0 }), "match number"],
    [input({ redTeams: [] }), "Red: enter"],
    [input({ blueTeams: [3, 4, 5] }), "at most 2"],
    [input({ blueTeams: [1, 4] }), "twice"],
    [input({ redScore: -1 }), "scores"],
    [input({ blueScore: 1.5 }), "scores"],
    [input({ redPenaltyPoints: -3 }), "Penalty"],
  ])("refuses %o", (bad, message) => {
    expect(handScoreProblem(bad, 2)).toContain(message);
  });
  it("follows the program's alliance size (three robots allowed on a three-robot program)", () => {
    expect(handScoreProblem(input({ redTeams: [1, 2, 5], blueTeams: [3, 4, 6] }), 3)).toBeNull();
  });
});

describe("storage helpers", () => {
  it("one document per team and event, the code lower-cased", () => {
    expect(officialScoresDocId("team1", " USWABON1 ")).toBe("team1_uswabon1");
    expect(handScoreKey("Playoff", 3)).toBe("Playoff-3");
  });
  it("parses the stored list, skipping malformed rows, in match order", () => {
    const parsed = parseHandScores({ scores: [score({ matchNumber: 20 }), { matchType: "Qualification" }, score({ matchType: "Practice", matchNumber: 2, excluded: true }), "junk"] });
    expect(parsed.map((s) => [s.matchType, s.matchNumber, s.excluded])).toEqual([["Practice", 2, true], ["Qualification", 20, false]]);
    expect(parseHandScores(undefined)).toEqual([]);
    expect(parseHandScores({ scores: "x" })).toEqual([]);
  });
  it("upsert replaces the same match and keeps whether it was excluded; remove and exclude touch one match", () => {
    const list = [score({ matchNumber: 11 }), score({ excluded: true })];
    const updated = upsertHandScore(list, score({ redScore: 99 }));
    expect(updated).toHaveLength(2);
    expect(updated[1]).toMatchObject({ redScore: 99, excluded: true });
    expect(removeHandScore(updated, "Qualification", 12).map((s) => s.matchNumber)).toEqual([11]);
    expect(setHandScoreExcluded(updated, "Qualification", 12, false)[1].excluded).toBe(false);
    expect(setHandScoreExcluded(updated, "Qualification", 12, false)[0]).toBe(updated[0]);
  });
});

describe("withHandScores (T-341: counts like an API score; the API wins)", () => {
  it("fills a match the API lists without a score, keeping the API's teams", () => {
    const out = withHandScores(new Map([["Qualification-12", api({ redTeams: [7, 8] })]]), [score()]);
    expect(out.get("Qualification-12")).toMatchObject({ id: "Q12", played: true, redTeams: [7, 8], blueTeams: [3, 4], redScore: 40, blueScore: 30 });
  });
  it("adds a match the API does not have, with the typed teams", () => {
    const out = withHandScores(new Map(), [score({ redPenaltyPoints: 6 })]);
    expect(out.get("Qualification-12")).toMatchObject({ redTeams: [1, 2], redScore: 40, redPenaltyPoints: 6 });
  });
  it("never replaces an API score, and an excluded score is ignored", () => {
    const scored = api({ redScore: 10, blueScore: 20 });
    expect(withHandScores(new Map([["Qualification-12", scored]]), [score()]).get("Qualification-12")).toBe(scored);
    expect(withHandScores(new Map(), [score({ excluded: true })]).size).toBe(0);
  });
  it("says how each stored score is used", () => {
    expect(handScoreUse(score(), undefined)).toBe("used");
    expect(handScoreUse(score({ excluded: true }), api())).toBe("excluded");
    expect(handScoreUse(score(), api({ redScore: 1, blueScore: 2 }))).toBe("official");
  });
});
