import { describe, expect, it } from "vitest";
import { isScoutMember } from "@/lib/scout-stats/scout-roles";

describe("isScoutMember (T-391)", () => {
  it("counts a scouting role, primary or secondary, data or not", () => {
    expect(isScoutMember({ primaryRole: "match-scout", secondaryRoles: [] })).toBe(true);
    expect(isScoutMember({ primaryRole: "drive-team", secondaryRoles: ["pit-scout"] })).toBe(true);
    expect(isScoutMember({ primaryRole: "guest" })).toBe(true);
    expect(isScoutMember({ primaryRole: "team-mentor", secondaryRoles: ["media"] })).toBe(false);
  });
});
