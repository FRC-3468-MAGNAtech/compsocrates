import { describe, expect, it } from "vitest";
import { EMPTY_ACHIEVEMENT_CONFIG } from "./config";
import { BASE_METRIC_IDS, type AchievementFacts } from "./metrics";
import { BEST_ACHIEVEMENT_LIMIT, bestEarned, compareRows, compareSummary } from "./compare";
import { buildItems } from "./view";

const build = (facts: AchievementFacts) => buildItems(EMPTY_ACHIEVEMENT_CONFIG, facts, BASE_METRIC_IDS);
const m = (value: number) => ({ all: { value, samples: value }, season: null });

describe("bestEarned (T-079)", () => {
  it("returns only earned achievements, never an unearned one", () => {
    const best = bestEarned(build({ "practice-sessions": m(3) }));
    expect(best.map((i) => i.id)).toEqual(["first-session"]);
  });

  it("keeps only the highest earned tier of one measure", () => {
    const best = bestEarned(build({ "practice-sessions": m(60) }));
    expect(best.map((i) => i.id)).toEqual(["fifty-sessions"]);
  });

  it("orders by category: accuracy before events before practice volume", () => {
    const best = bestEarned(build({ "practice-sessions": m(12), "best-accuracy": m(100), "events-attended": m(5) }));
    expect(best.map((i) => i.id)).toEqual(["perfect-session", "event-veteran", "ten-sessions"]);
  });

  it("is empty when nothing is earned, and respects the limit", () => {
    expect(bestEarned(build({}))).toEqual([]);
    const all = build({ "practice-sessions": m(60), "best-accuracy": m(100), "events-attended": m(9), "longest-streak": m(9), "excellent-categories": m(2), "perfect-entries": m(3) });
    expect(bestEarned(all).length).toBeLessThanOrEqual(BEST_ACHIEVEMENT_LIMIT);
    expect(bestEarned(all, 2)).toHaveLength(2);
    expect(bestEarned(all, 0)).toEqual([]);
  });
});

describe("compareRows (T-079)", () => {
  const theirs = build({ "practice-sessions": m(12), "best-accuracy": m(100) });
  const mine = build({ "practice-sessions": m(3) });

  it("lists every achievement of the person, earned first, each with the viewer's own", () => {
    const rows = compareRows(theirs, mine);
    expect(rows).toHaveLength(theirs.length);
    const earnedIds = theirs.filter((i) => i.progress.earned).map((i) => i.id);
    expect(rows.slice(0, earnedIds.length).every((r) => r.theirs.progress.earned)).toBe(true);
    const ten = rows.find((r) => r.id === "ten-sessions");
    expect(ten?.theirs.progress.earned).toBe(true);
    expect(ten?.mine?.progress.earned).toBe(false);
    expect(ten?.mine?.progress.current).toBe(3);
  });

  it("has no viewer item when the viewer lacks that achievement", () => {
    const rows = compareRows(theirs, []);
    expect(rows.every((r) => r.mine === null)).toBe(true);
  });

  it("summarizes who earned what", () => {
    const s = compareSummary(compareRows(theirs, mine));
    expect(s.total).toBe(theirs.length);
    expect(s.theirEarned).toBe(3);
    expect(s.yourEarned).toBe(1);
    expect(s.both).toBe(1);
  });
});
