import { describe, expect, it } from "vitest";
import { buildStreakCards, dayWord } from "./streaks";

const cards = (practice: { current: number; longest: number }, perfectTrial: { current: number; longest: number }) => buildStreakCards({ practice, perfectTrial });

describe("streak cards (T-047)", () => {
  it("two cards in order: practice, then 100% Trial, with the goals of their achievements", () => {
    const [practice, perfect] = cards({ current: 0, longest: 0 }, { current: 0, longest: 0 });
    expect(practice).toMatchObject({ id: "practice", goal: 5, achievementName: "5-Day Streak", current: 0, best: 0 });
    expect(perfect).toMatchObject({ id: "perfect-trial", goal: 5, achievementName: "King of the Hill", current: 0, best: 0 });
  });

  it("a run in progress says how many days are left", () => {
    expect(cards({ current: 3, longest: 3 }, { current: 4, longest: 4 })[0].status).toBe("2 more days in a row for 5-Day Streak. Keep it going today.");
    expect(cards({ current: 3, longest: 3 }, { current: 4, longest: 4 })[1].status).toBe("1 more day in a row for King of the Hill. Keep it going today.");
  });

  it("a reached goal says so", () => {
    expect(cards({ current: 6, longest: 6 }, { current: 5, longest: 5 })[1].status).toBe("King of the Hill: goal of 5 days reached.");
  });

  it("no current run: the goal, or a note that the achievement is already earned from a past run", () => {
    expect(cards({ current: 0, longest: 2 }, { current: 0, longest: 0 })[0].status).toBe("5 days in a row earns 5-Day Streak.");
    expect(cards({ current: 0, longest: 7 }, { current: 0, longest: 5 })[1].status).toContain("already earned");
  });

  it("best is never below the current run", () => {
    expect(cards({ current: 2, longest: 0 }, { current: 0, longest: 0 })[0].best).toBe(2);
    expect(cards({ current: 1, longest: 6 }, { current: 0, longest: 0 })[0].best).toBe(6);
  });

  it("day / days", () => {
    expect(dayWord(1)).toBe("day");
    expect(dayWord(0)).toBe("days");
    expect(dayWord(5)).toBe("days");
  });
});
