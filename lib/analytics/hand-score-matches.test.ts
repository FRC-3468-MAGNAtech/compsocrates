import { describe, expect, it } from "vitest";
import { officialMatchesWithHandScores, officialWithHandScores } from "@/lib/analytics/hand-score-matches";
import type { HandScore } from "@/lib/analytics/official-scores";
import type { OfficialMatch } from "@/lib/analytics/match-breakdown";

const api = (n: number, red: number | null, blue: number | null, teams = true): OfficialMatch => ({
  eventCode: "2026abc",
  matchType: "Qualification",
  matchNumber: n,
  played: red !== null,
  series: null,
  startTime: "t",
  red: { teams: teams ? [1, 2] : [], score: red, penaltyPoints: null },
  blue: { teams: teams ? [3, 4] : [], score: blue, penaltyPoints: null },
});

const hand = (n: number, extra: Partial<HandScore> = {}): HandScore => ({
  matchType: "Qualification",
  matchNumber: n,
  redTeams: [9, 8],
  blueTeams: [7, 6],
  redScore: 50,
  blueScore: 40,
  redPenaltyPoints: 5,
  bluePenaltyPoints: null,
  excluded: false,
  enteredBy: "u",
  enteredAt: "2026-12-12T00:00:00Z",
  ...extra,
});

describe("officialWithHandScores (T-369)", () => {
  it("fills a listed match the API has no score for, keeping the API's teams", () => {
    const [m] = officialWithHandScores("2026abc", [api(1, null, null)], [hand(1)]);
    expect(m.played).toBe(true);
    expect(m.red).toEqual({ teams: [1, 2], score: 50, penaltyPoints: 5 });
    expect(m.blue.score).toBe(40);
    expect(m.startTime).toBe("t");
  });

  it("uses the typed teams when the API lists none, and adds a match the API does not list", () => {
    const out = officialWithHandScores("2026abc", [api(1, null, null, false)], [hand(1), hand(2)]);
    expect(out).toHaveLength(2);
    expect(out[0].red.teams).toEqual([9, 8]);
    expect(out[1]).toMatchObject({ matchNumber: 2, played: true, red: { teams: [9, 8], score: 50 } });
  });

  it("an API score wins and an excluded score changes nothing", () => {
    const listed = [api(1, 10, 20), api(2, null, null)];
    expect(officialWithHandScores("2026abc", listed, [hand(1), hand(2, { excluded: true })])).toEqual(listed);
  });

  it("applies each event's scores to that event only", () => {
    const other = { ...api(1, null, null), eventCode: "2026xyz" };
    const out = officialMatchesWithHandScores([api(1, null, null), other], new Map([["2026abc", [hand(1)]]]));
    expect(out[0].red.score).toBe(50);
    expect(out[1].red.score).toBeNull();
  });
});
