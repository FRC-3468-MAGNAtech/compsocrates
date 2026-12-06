import { describe, expect, it } from "vitest";
import { canSeeRescoutFlags, flagSummary } from "@/lib/scout-stats/rescout-marks";

describe("canSeeRescoutFlags", () => {
  const viewer = (primaryRole: string, over: Record<string, unknown> = {}) => ({ isAdmin: false, primaryRole: primaryRole as never, secondaryRoles: [] as never[], ...over });
  it("allows admins, Team Coaches and Team Mentors (primary or secondary), and no one else", () => {
    expect(canSeeRescoutFlags(viewer("match-scout", { isAdmin: true }))).toBe(true);
    expect(canSeeRescoutFlags(viewer("team-coach"))).toBe(true);
    expect(canSeeRescoutFlags(viewer("team-mentor"))).toBe(true);
    expect(canSeeRescoutFlags(viewer("match-scout", { secondaryRoles: ["team-mentor"] }))).toBe(true);
    expect(canSeeRescoutFlags(viewer("lead-scout"))).toBe(false);
    expect(canSeeRescoutFlags(viewer("match-scout"))).toBe(false);
    expect(canSeeRescoutFlags(null)).toBe(false);
  });
});

describe("flagSummary", () => {
  it("is empty without flags", () => {
    expect(flagSummary(undefined)).toEqual({ count: 0, topSuspicion: null, lines: [] });
    expect(flagSummary({ flagged: [] }).count).toBe(0);
  });

  it("counts the flagged alliances, takes the highest share and words each one", () => {
    const s = flagSummary({
      flagged: [
        { matchKey: "q5", eventKey: "2026arli", alliance: "red", suspicion: 60, similarity: 67, required: 95 },
        { matchKey: "q9", eventKey: "2026arli", alliance: "blue", suspicion: null, similarity: 70, required: 90 },
      ],
    });
    expect(s.count).toBe(2);
    expect(s.topSuspicion).toBe(60);
    expect(s.lines[0]).toContain("67%");
    expect(s.lines[0]).toContain("60%");
    expect(s.lines[1]).toContain("Blue alliance");
    expect(s.lines[1]).not.toContain("share");
  });
});
