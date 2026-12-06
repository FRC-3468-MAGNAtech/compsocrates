import { describe, expect, it } from "vitest";
import { groupRescouts, toRescout, type Rescout } from "@/lib/analytics/rescouts";
import { allianceAccuracyOf, isAccurateRescout, isClosedVerdict, requiredSimilarity, rescoutVerdict, robotSimilarity, suspicionShares, type OriginalRobot } from "@/lib/analytics/rescout-verdict";

const row = (team: number, scoutedScore: number | null, over: Partial<Record<string, unknown>> = {}): Rescout =>
  toRescout(`r${team}`, { teamId: "T1", eventKey: "2026arli", matchKey: "q5", alliance: "red", status: "submitted", scoutedScore, officialScore: 100, penaltyPoints: 0, submittedAt: 1000, teamNumber: team, ...over });

const originals = (scores: Array<number | null>): Map<number, OriginalRobot> =>
  new Map(scores.map((score, i): [number, OriginalRobot] => [i + 1, { teamNumber: i + 1, score, scoutId: `u${i + 1}`, scoutName: `Scout ${i + 1}` }]));

/** A complete red group whose robots scored `scores` (the official score is 100 with no penalty, so the group accuracy is their sum as a percent of 100). */
const group = (scores: number[]) => [...groupRescouts(scores.map((s, i) => row(i + 1, s))).values()][0];

describe("isAccurateRescout (rule 1)", () => {
  it("accepts a re-scout at or above the original accuracy", () => {
    expect(isAccurateRescout(80, 80)).toBe(true);
    expect(isAccurateRescout(80, 100)).toBe(true);
    expect(isAccurateRescout(80, 79)).toBe(false);
  });
  it("accepts 95 or more when the original is above 95", () => {
    expect(isAccurateRescout(100, 95)).toBe(true);
    expect(isAccurateRescout(100, 94)).toBe(false);
    expect(isAccurateRescout(97, 96)).toBe(true);
  });
  it("does not use the 95 shortcut when the original is exactly 95", () => {
    expect(isAccurateRescout(95, 94)).toBe(false);
    expect(isAccurateRescout(95, 95)).toBe(true);
  });
  it("compares the whole percents the page shows", () => {
    expect(isAccurateRescout(80.4, 79.6)).toBe(true);
  });
});

describe("requiredSimilarity (rule 2's pass mark)", () => {
  it("is 95 minus the distance between the two accuracies (the owner's examples)", () => {
    expect(requiredSimilarity(100, 100)).toBe(95);
    expect(requiredSimilarity(90, 100)).toBe(85);
    expect(requiredSimilarity(100, 96)).toBe(91);
  });
  it("never goes below zero", () => {
    expect(requiredSimilarity(0, 100)).toBe(0);
  });
});

describe("robotSimilarity", () => {
  it("is 1 - |new - old| / max, as a percent", () => {
    expect(robotSimilarity(40, 40)).toBe(100);
    expect(robotSimilarity(40, 30)).toBe(75);
    expect(robotSimilarity(30, 40)).toBe(75);
    expect(robotSimilarity(0, 0)).toBe(100);
    expect(robotSimilarity(0, 10)).toBe(0);
  });
  it("is null when a score is missing", () => {
    expect(robotSimilarity(null, 5)).toBeNull();
    expect(robotSimilarity(5, null)).toBeNull();
  });
});

describe("rescoutVerdict", () => {
  it("is pending until every robot is re-scouted", () => {
    const partial = [...groupRescouts([row(1, 30), row(2, 30)]).values()][0];
    expect(rescoutVerdict(partial, 90, originals([30, 30, 30])).status).toBe("pending");
  });

  it("keeps the alliance open and flags no one when the re-scout is not accurate", () => {
    const v = rescoutVerdict(group([20, 20, 20]), 90, originals([30, 30, 30]));
    expect(v).toMatchObject({ status: "unconfirmed", accurate: false, similarity: null, required: null, suspects: [] });
    expect(isClosedVerdict(v)).toBe(false);
  });

  it("cannot judge an alliance whose live accuracy is unknown", () => {
    expect(rescoutVerdict(group([30, 30, 30]), null, originals([30, 30, 30])).status).toBe("unconfirmed");
  });

  it("cannot check an alliance when a live score is missing", () => {
    expect(rescoutVerdict(group([30, 30, 30]), 90, originals([30, null, 30]))).toMatchObject({ status: "unconfirmed", accurate: true });
  });

  it("passes an identical re-scout at 100 and 100 (needs 95) and closes the alliance", () => {
    const v = rescoutVerdict(group([40, 30, 30]), 100, originals([40, 30, 30]));
    expect(v).toMatchObject({ status: "passed", accurate: true, required: 95, similarity: 100, suspects: [] });
    expect(isClosedVerdict(v)).toBe(true);
  });

  it("uses the lower pass mark when the accuracies are 90 and 100 (85)", () => {
    // robots: 40 vs 34 (85), 30 vs 30 (100), 30 vs 24 (80): mean 88 >= 85
    const v = rescoutVerdict(group([40, 30, 30]), 90, originals([34, 30, 24]));
    expect(v).toMatchObject({ status: "passed", required: 85, similarity: 88 });
  });

  it("fails below the pass mark and names every original scout, most suspicious first", () => {
    // robots: 40 vs 20 (50), 30 vs 30 (100), 30 vs 15 (50): mean 67 < 95
    const v = rescoutVerdict(group([40, 30, 30]), 100, originals([20, 30, 15]));
    expect(v.status).toBe("failed");
    expect(v.similarity).toBe(67);
    expect(v.required).toBe(95);
    expect(v.suspects.map((s) => s.scoutId).sort()).toEqual(["u1", "u2", "u3"]);
    expect(v.suspects[0].suspicion).toBeGreaterThanOrEqual(v.suspects[1].suspicion);
    expect(v.suspects.find((s) => s.scoutId === "u2")?.suspicion).toBe(0);
    expect(v.suspects.reduce((sum, s) => sum + s.suspicion, 0)).toBe(100);
    expect(isClosedVerdict(v)).toBe(false);
  });
});

describe("suspicionShares", () => {
  const robot = (teamNumber: number, similarity: number) => ({ teamNumber, score: 1, scoutId: `u${teamNumber}`, scoutName: `S${teamNumber}`, rescoutScore: 1, similarity });
  it("splits equally when every robot is identical", () => {
    expect(suspicionShares([robot(1, 100), robot(2, 100)]).map((s) => s.suspicion)).toEqual([50, 50]);
  });
  it("weights by dissimilarity", () => {
    const shares = suspicionShares([robot(1, 90), robot(2, 70), robot(3, 100)]);
    expect(shares.map((s) => [s.teamNumber, s.suspicion])).toEqual([[2, 75], [1, 25], [3, 0]]);
  });
});

describe("allianceAccuracyOf", () => {
  const entry = (value: number | null, status: "complete" | "incomplete" = "complete") => ({ accuracy: { status, value } as never });
  it("takes the best complete accuracy as a percent", () => {
    expect(allianceAccuracyOf([entry(0.8), entry(0.9), entry(null), entry(0.99, "incomplete")])).toBe(90);
    expect(allianceAccuracyOf([{ accuracy: null }])).toBeNull();
  });
});
