import { describe, expect, it } from "vitest";
import type { OfficialAlliance, OfficialMatch } from "@/lib/analytics/match-breakdown";
import { mulberry32, seededShuffle } from "@/lib/scheduler/rng";
import { DEFAULT_EPA_PASSES, ELIMINATION_WEIGHT, computeEpa, epaMatchesFromOfficial, learningRate, rankEpa, type EpaMatch } from "./index";

/** Spearman rank correlation (average ranks for ties). */
function spearman(a: number[], b: number[]): number {
  const ranks = (xs: number[]) => {
    const order = xs.map((v, i) => ({ v, i })).sort((p, q) => p.v - q.v);
    const r = new Array<number>(xs.length);
    for (let i = 0; i < order.length; ) {
      let j = i;
      while (j + 1 < order.length && order[j + 1].v === order[i].v) j++;
      for (let k = i; k <= j; k++) r[order[k].i] = (i + j) / 2 + 1;
      i = j + 1;
    }
    return r;
  };
  const ra = ranks(a);
  const rb = ranks(b);
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  const ma = mean(ra);
  const mb = mean(rb);
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < ra.length; i++) {
    num += (ra[i] - ma) * (rb[i] - mb);
    da += (ra[i] - ma) ** 2;
    db += (rb[i] - mb) ** 2;
  }
  return num / Math.sqrt(da * db);
}

/** Box-Muller from a seeded uniform source. */
function gaussian(rng: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
}

/**
 * A simulated event: every team has a hidden strength; an alliance scores the
 * sum of its two teams' strengths plus noise. Matches are built from shuffled
 * rounds so every team plays about the same number of times.
 */
function simulate(teamCount: number, rounds: number, noise: number, seed: number, size = 2) {
  const rng = mulberry32(seed);
  const teams = Array.from({ length: teamCount }, (_, i) => 1000 + i);
  const strength = new Map(teams.map((t) => [t, 10 + rng() * 50]));
  const matches: EpaMatch[] = [];
  for (let r = 0; r < rounds; r++) {
    const order = seededShuffle(teams, rng);
    for (let i = 0; i + 2 * size - 1 < order.length; i += 2 * size) {
      const alliance = (teams: number[]) => ({
        teams,
        score: Math.max(0, teams.reduce((s, t) => s + strength.get(t)!, 0) + gaussian(rng) * noise),
      });
      matches.push({ red: alliance(order.slice(i, i + size)), blue: alliance(order.slice(i + size, i + 2 * size)) });
    }
  }
  return { teams, strength, matches };
}

describe("learningRate", () => {
  it("is the Statbotics rate: 1/3 up to 6 matches, falling to 0.2 by 12, then fixed", () => {
    expect(learningRate(0)).toBeCloseTo(1 / 3);
    expect(learningRate(6)).toBeCloseTo(1 / 3);
    expect(learningRate(9)).toBeCloseTo((2 / 3) * 0.4);
    expect(learningRate(12)).toBeCloseTo(0.2);
    expect(learningRate(50)).toBeCloseTo(0.2);
  });
});

describe("computeEpa", () => {
  it("returns nothing for no matches", () => {
    const r = computeEpa([]);
    expect(r.epa.size).toBe(0);
    expect(r.matchesPlayed.size).toBe(0);
  });

  it("starts every team at the average alliance score / 2 and moves one third of the error, split over the alliance, in the first match", () => {
    // One match: red 60, blue 20 -> average 40 -> initial 20 per team. Red predicted 40, error +20,
    // first-match rate 1/3 -> each red team gains (1/3) * 20 / 2 = 3.33 -> 23.33; blue error -20 -> each blue team 16.67.
    const r = computeEpa([{ red: { teams: [1, 2], score: 60 }, blue: { teams: [3, 4], score: 20 } }]);
    expect(r.epa.get(1)).toBeCloseTo(70 / 3);
    expect(r.epa.get(2)).toBeCloseTo(70 / 3);
    expect(r.epa.get(3)).toBeCloseTo(50 / 3);
    expect(r.epa.get(4)).toBeCloseTo(50 / 3);
    expect(r.matchesPlayed.get(1)).toBe(1);
  });

  it("works for 3-robot alliances: starts at average / 3 and splits the error over three teams", () => {
    // red 90, blue 30 -> average 60 -> initial 20 per team. Red predicted 60, error +30, rate 1/3 -> each red team +(1/3) * 30 / 3 = 3.33;
    // blue predicted 60, error -30 -> each blue team -3.33.
    const r = computeEpa([{ red: { teams: [1, 2, 3], score: 90 }, blue: { teams: [4, 5, 6], score: 30 } }]);
    for (const t of [1, 2, 3]) expect(r.epa.get(t)).toBeCloseTo(70 / 3);
    for (const t of [4, 5, 6]) expect(r.epa.get(t)).toBeCloseTo(50 / 3);
  });

  it("is one forward pass by default (the same as passes: 1; passes: 2 replays and differs)", () => {
    expect(DEFAULT_EPA_PASSES).toBe(1);
    const { matches } = simulate(12, 6, 5, 3);
    expect([...computeEpa(matches).epa]).toEqual([...computeEpa(matches, { passes: 1 }).epa]);
    expect([...computeEpa(matches, { passes: 2 }).epa]).not.toEqual([...computeEpa(matches).epa]);
  });

  it("predicts both alliances from pre-match ratings (red/blue order can't matter)", () => {
    const a = computeEpa([{ red: { teams: [1, 2], score: 60 }, blue: { teams: [3, 4], score: 20 } }]);
    const b = computeEpa([{ red: { teams: [3, 4], score: 20 }, blue: { teams: [1, 2], score: 60 } }]);
    for (const t of [1, 2, 3, 4]) expect(a.epa.get(t)).toBeCloseTo(b.epa.get(t)!);
  });

  it("counts matches per team and rates only teams that played", () => {
    const r = computeEpa([
      { red: { teams: [1, 2], score: 50 }, blue: { teams: [3, 4], score: 40 } },
      { red: { teams: [1, 3], score: 45 }, blue: { teams: [2, 5], score: 30 } },
    ]);
    expect(r.matchesPlayed.get(1)).toBe(2);
    expect(r.matchesPlayed.get(4)).toBe(1);
    expect(r.matchesPlayed.get(5)).toBe(1);
    expect(r.epa.has(99)).toBe(false);
  });

  it("handles teams with very few matches without NaN", () => {
    const { matches } = simulate(12, 1, 5, 1); // each team plays once
    const r = computeEpa(matches);
    expect(r.epa.size).toBe(12);
    expect([...r.epa.values()].every(Number.isFinite)).toBe(true);
    expect([...r.matchesPlayed.values()].every((n) => n === 1)).toBe(true);
  });

  it("is deterministic and does not mutate its input", () => {
    const { matches } = simulate(12, 6, 5, 2);
    const copy = JSON.parse(JSON.stringify(matches));
    const a = computeEpa(matches);
    const b = computeEpa(matches);
    expect([...a.epa]).toEqual([...b.epa]);
    expect(matches).toEqual(copy);
  });

  it("counts an elimination match at one third of the step and does not raise the team's match count", () => {
    // Qualification: red 60, blue 20 -> prior 20 each -> red 70/3, blue 50/3 after one match (rate 1/3).
    // Elimination, same alliances, same scores: red predicted 140/3, error 60 - 140/3 = 40/3, the team has played 1 match so the rate is learningRate(1) = 1/3,
    // weight 1/3, shared over 2 teams: each red team gains (1/3) * (1/3) * (40/3) / 2.
    const quals: EpaMatch = { red: { teams: [1, 2], score: 60 }, blue: { teams: [3, 4], score: 20 } };
    const r = computeEpa([quals, { ...quals, elimination: true }]);
    const redGain = (ELIMINATION_WEIGHT * learningRate(1) * (60 - 140 / 3)) / 2;
    expect(r.epa.get(1)).toBeCloseTo(70 / 3 + redGain);
    // Blue was predicted from its pre-match 50/3 each (100/3), scored 20: error -40/3.
    expect(r.epa.get(3)).toBeCloseTo(50 / 3 + (ELIMINATION_WEIGHT * learningRate(1) * (20 - 100 / 3)) / 2);
    expect(r.matchesPlayed.get(1)).toBe(1);
    expect(ELIMINATION_WEIGHT).toBeCloseTo(1 / 3);
  });

  it("starts teams from the qualification average only, so a lopsided playoff does not move the prior", () => {
    const quals: EpaMatch = { red: { teams: [1, 2], score: 60 }, blue: { teams: [3, 4], score: 20 } };
    // Teams 5 to 8 appear only in an elimination match (prior 20 each, from the qualification average of 40 per alliance).
    const r = computeEpa([quals, { red: { teams: [5, 6], score: 1000 }, blue: { teams: [7, 8], score: 0 }, elimination: true }]);
    expect(r.epa.get(5)).toBeCloseTo(20 + (ELIMINATION_WEIGHT * learningRate(0) * (1000 - 40)) / 2);
    expect(r.epa.get(7)).toBeCloseTo(20 + (ELIMINATION_WEIGHT * learningRate(0) * (0 - 40)) / 2);
    expect(r.matchesPlayed.has(5)).toBe(false);
  });

  it("falls back to all matches for the prior when only elimination matches exist", () => {
    const r = computeEpa([{ red: { teams: [1, 2], score: 60 }, blue: { teams: [3, 4], score: 20 }, elimination: true }]);
    // prior 20; red predicted 40, error 20; weight 1/3 and rate 1/3 over 2 teams: +20/18 each.
    expect(r.epa.get(1)).toBeCloseTo(20 + 20 / 18);
    expect(r.matchesPlayed.size).toBe(0);
  });

  it("ratings of a made-up all-equal event stay equal", () => {
    const matches: EpaMatch[] = [
      { red: { teams: [1, 2], score: 40 }, blue: { teams: [3, 4], score: 40 } },
      { red: { teams: [1, 3], score: 40 }, blue: { teams: [2, 4], score: 40 } },
    ];
    const r = computeEpa(matches);
    for (const v of r.epa.values()) expect(v).toBeCloseTo(20);
  });
});

describe("computeEpa recovers hidden strengths (simulated events)", () => {
  // The prompt's bar: Spearman >= 0.85 with 10+ matches per team.
  for (const seed of [1, 2, 3, 4, 5]) {
    it(`24 teams, 12 matches each, noise 8 (seed ${seed})`, () => {
      const { teams, strength, matches } = simulate(24, 12, 8, seed);
      const { epa, matchesPlayed } = computeEpa(matches);
      expect(Math.min(...matchesPlayed.values())).toBeGreaterThanOrEqual(10);
      const rho = spearman(
        teams.map((t) => epa.get(t)!),
        teams.map((t) => strength.get(t)!)
      );
      expect(rho).toBeGreaterThanOrEqual(0.85);
    });
  }

  it("also holds with noisier scores (noise 15) and a larger field", () => {
    const { teams, strength, matches } = simulate(40, 12, 15, 11);
    const { epa } = computeEpa(matches);
    expect(
      spearman(
        teams.map((t) => epa.get(t)!),
        teams.map((t) => strength.get(t)!)
      )
    ).toBeGreaterThanOrEqual(0.85);
  });

  it("ranks the strongest team near the top", () => {
    const { teams, strength, matches } = simulate(24, 12, 8, 7);
    const ranked = rankEpa(computeEpa(matches));
    const best = teams.reduce((a, b) => (strength.get(a)! > strength.get(b)! ? a : b));
    expect(ranked.findIndex((r) => r.team === best)).toBeLessThan(4);
  });

  it("3-robot alliances (FRC) clear the bar too: 24 teams, 12 matches each, noise 8, on average over 10 seeds", () => {
    let total = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const { teams, strength, matches } = simulate(24, 12, 8, seed, 3);
      const { epa } = computeEpa(matches);
      total += spearman(
        teams.map((t) => epa.get(t)!),
        teams.map((t) => strength.get(t)!)
      );
    }
    expect(total / 10).toBeGreaterThanOrEqual(0.85);
  });

  it("a short event (6 matches each) still ranks well on average: 2-robot and 3-robot alliances", () => {
    for (const size of [2, 3]) {
      let total = 0;
      for (let seed = 1; seed <= 10; seed++) {
        const { teams, strength, matches } = simulate(24, 6, 8, seed, size);
        const { epa } = computeEpa(matches);
        total += spearman(
          teams.map((t) => epa.get(t)!),
          teams.map((t) => strength.get(t)!)
        );
      }
      expect(total / 10).toBeGreaterThanOrEqual(0.8);
    }
  });
});

describe("epaMatchesFromOfficial", () => {
  const m = (over: Omit<Partial<OfficialMatch>, "red" | "blue"> & { red?: Partial<OfficialAlliance>; blue?: Partial<OfficialAlliance> } = {}): OfficialMatch => ({
    eventCode: "E",
    matchType: "Qualification",
    matchNumber: 1,
    played: true,
    ...over,
    red: { teams: [1, 2], score: 80, penaltyPoints: 10, ...over.red },
    blue: { teams: [3, 4], score: 60, penaltyPoints: 0, ...over.blue },
  });

  it("subtracts each alliance's awarded penalty points from its score", () => {
    const [match] = epaMatchesFromOfficial([m()]);
    expect(match.red.score).toBe(70);
    expect(match.blue.score).toBe(60);
  });

  it("uses the raw score when the API gave no penalty figure", () => {
    const [match] = epaMatchesFromOfficial([m({ red: { penaltyPoints: null } })]);
    expect(match.red.score).toBe(80);
  });

  it("never goes below zero", () => {
    expect(epaMatchesFromOfficial([m({ red: { score: 5, penaltyPoints: 20 } })])[0].red.score).toBe(0);
  });

  it("keeps only played qualification and playoff matches with teams and scores, qualifications first in match-number order", () => {
    const result = epaMatchesFromOfficial([
      m({ matchNumber: 3 }),
      m({ matchNumber: 1, red: { teams: [9, 8] } }),
      m({ matchNumber: 2, matchType: "Playoff", red: { teams: [7, 6] } }),
      m({ matchNumber: 4, matchType: "Practice" }),
      m({ matchNumber: 5, played: false }),
      m({ matchNumber: 6, red: { score: null } }),
      m({ matchNumber: 7, blue: { teams: [] } }),
      m({ matchNumber: 8, matchType: "Playoff", played: false }),
    ]);
    expect(result).toHaveLength(3);
    expect(result[0].red.teams).toEqual([9, 8]); // match 1 before match 3
    expect(result[1].red.teams).toEqual([1, 2]);
    expect(result[2].red.teams).toEqual([7, 6]); // the playoff match comes after every qualification match
    expect(result.map((r) => r.elimination ?? false)).toEqual([false, false, true]);
  });

  it("sorts playoff matches by match number and puts them after later-numbered qualifications", () => {
    const result = epaMatchesFromOfficial([
      m({ matchNumber: 2, matchType: "Playoff", red: { teams: [20, 21] } }),
      m({ matchNumber: 1, matchType: "Playoff", red: { teams: [10, 11] } }),
      m({ matchNumber: 90 }),
    ]);
    expect(result.map((r) => r.red.teams[0])).toEqual([1, 10, 20]);
  });
});
