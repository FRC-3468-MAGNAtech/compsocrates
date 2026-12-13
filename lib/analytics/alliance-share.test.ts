import { describe, expect, it } from "vitest";
import { allianceShares, contributionRate, entryShares, partnersFromMatches, teamShares, type ShareAlliance } from "@/lib/analytics/alliance-share";

const both = (value: number | null, a: number | null, b: number | null): ShareAlliance => ({
  value,
  robots: [
    { teamNumber: 1, contribution: a },
    { teamNumber: 2, contribution: b },
  ],
});

describe("alliance shares (T-290)", () => {
  it("splits the alliance value by what each robot put in", () => {
    const shares = allianceShares(both(4, 30, 10), null);
    expect(shares.get(1)).toBe(3);
    expect(shares.get(2)).toBe(1);
  });

  it("splits evenly when both robots were scouted with nothing put in", () => {
    const shares = allianceShares(both(2, 0, 0), null);
    expect(shares.get(1)).toBe(1);
    expect(shares.get(2)).toBe(1);
  });

  it("gives 0 when the alliance scored none", () => {
    expect(allianceShares(both(0, 12, 8), null).get(1)).toBe(0);
  });

  it("uses the event's rate when the partner was not scouted, capped at the alliance value", () => {
    expect(allianceShares(both(4, 20, null), 10).get(1)).toBe(2);
    expect(allianceShares(both(1, 40, null), 10).get(1)).toBe(1);
    expect(allianceShares(both(4, 20, null), null).has(1)).toBe(false);
    expect(allianceShares(both(4, 20, null), 10).has(2)).toBe(false);
  });

  it("gives no share when no one recorded the alliance value", () => {
    expect(allianceShares(both(null, 20, 20), 10).size).toBe(0);
  });

  it("takes the rate only from fully scouted alliances that scored", () => {
    expect(contributionRate([both(4, 30, 10), both(2, 10, 10), both(3, 20, null), both(0, 8, 8)])).toBe(10);
    expect(contributionRate([both(3, 20, null)])).toBeNull();
  });
});

describe("team shares over entries (T-290)", () => {
  const spec = { key: "tips", contribution: (v: Record<string, unknown>) => (typeof v.balls === "number" ? v.balls : null) };
  const entry = (teamNumber: number, matchNumber: number, values: Record<string, unknown>, sessionId: string | null = null) => ({
    teamNumber,
    eventCode: "E",
    matchType: "Qualification",
    matchNumber,
    sessionId,
    submittedAt: `2026-01-01T00:00:0${matchNumber}Z`,
    values,
  });

  it("finds a live entry's partner from the schedule and a practice entry's from its session", () => {
    const partnersOf = partnersFromMatches([{ eventCode: "E", matchType: "Qualification", matchNumber: 1, red: { teams: [1, 2] }, blue: { teams: [3, 4] } }]);
    const shares = teamShares(
      [
        entry(1, 1, { tips: 4, balls: 30 }),
        entry(2, 1, { balls: 10 }),
        entry(3, 1, { tips: 2, balls: 8 }), // blue: partner not scouted, so the event rate is used (balls per tip over the fully scouted alliances)
        entry(5, 2, { tips: 3, balls: 6 }, "s1"),
        entry(6, 2, { balls: 3 }, "s1"),
      ],
      [spec],
      partnersOf
    );
    expect(shares.get(1)?.tips).toEqual({ avg: 3, high: 3, matches: 1, allianceAvg: 4 });
    expect(shares.get(2)?.tips.avg).toBe(1);
    expect(shares.get(3)?.tips.avg).toBeCloseTo(8 / (49 / 7), 10); // rate over both fully scouted alliances: (40 + 9) balls / (4 + 3) tips
    expect(shares.get(5)?.tips.avg).toBe(2);
    expect(shares.get(6)?.tips.avg).toBe(1);
    expect(shares.has(4)).toBe(false);
  });

  it("leaves out a live entry whose match is not on the schedule", () => {
    expect(teamShares([entry(1, 9, { tips: 4, balls: 30 })], [spec], partnersFromMatches([])).size).toBe(0);
  });
});

describe("entry shares (T-357)", () => {
  const spec = { key: "tips", contribution: (v: Record<string, unknown>) => (typeof v.balls === "number" ? v.balls : null) };
  const entry = (id: string, teamNumber: number, values: Record<string, unknown>, sessionId: string | null = null) => ({
    id,
    teamNumber,
    eventCode: "E",
    matchType: "Qualification",
    matchNumber: 1,
    sessionId,
    submittedAt: `2026-01-01T00:00:00Z`,
    values,
  });
  const partnersOf = partnersFromMatches([{ eventCode: "E", matchType: "Qualification", matchNumber: 1, red: { teams: [1, 2] }, blue: { teams: [3, 4] } }]);

  it("gives each entry its robot's share and the alliance value, whichever entry recorded the value", () => {
    const shares = entryShares([entry("a", 1, { tips: 4, balls: 30 }), entry("b", 2, { balls: 10 })], [spec], partnersOf);
    expect(shares.get("a")?.tips).toEqual({ share: 3, allianceValue: 4 });
    expect(shares.get("b")?.tips).toEqual({ share: 1, allianceValue: 4 });
  });

  it("splits evenly only when asked and nothing is known of who put what", () => {
    const entries = [entry("a", 1, { tips: 4 }), entry("b", 2, {})];
    expect(entryShares(entries, [spec], partnersOf).size).toBe(0);
    const even = entryShares(entries, [spec], partnersOf, { evenSplit: true });
    expect(even.get("a")?.tips.share).toBe(2);
    expect(even.get("b")?.tips.share).toBe(2);
  });

  it("gives no share when the alliance value was never recorded", () => {
    expect(entryShares([entry("a", 1, { balls: 30 }), entry("b", 2, { balls: 10 })], [spec], partnersOf, { evenSplit: true }).size).toBe(0);
  });
});
