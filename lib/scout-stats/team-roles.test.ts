import { describe, expect, it } from "vitest";
import { teamRoleOptions } from "./team-roles";

describe("teamRoleOptions (Scout Accuracy Role filter, T-059)", () => {
  it("lists each role some member holds, primary or secondary, once, in the canonical order", () => {
    const options = teamRoleOptions([
      { primaryRole: "lead-scout", secondaryRoles: ["pit-scout"] },
      { primaryRole: "match-scout", secondaryRoles: ["pit-scout"] },
    ]);
    expect(options.map((o) => o.id)).toEqual(["match-scout", "pit-scout", "lead-scout"]);
    expect(options.every((o) => o.label.length > 0)).toBe(true);
  });

  it("leaves out roles nobody holds, and is empty for an empty roster", () => {
    const ids = teamRoleOptions([{ primaryRole: "match-scout", secondaryRoles: [] }]).map((o) => o.id);
    expect(ids).toEqual(["match-scout"]);
    expect(teamRoleOptions([])).toEqual([]);
  });
});
