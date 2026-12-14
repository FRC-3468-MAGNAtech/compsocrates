import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { dashboardRegistry } from "@/components/dashboard/registry";
import { ROLE_SOURCES } from "@/lib/dashboard/roles";
import { canEditJudgeBook } from "@/lib/judge-book/model";
import { NON_REQUESTABLE_ROLES, isRequestableRole } from "@/lib/memberships/flows";
import { PAGES } from "@/lib/page-access/pages";
import { canAccessPage, defaultRoleGrants, parsePageAccess } from "@/lib/page-access/access";
import { PICK_LIST_EDITOR_ROLES, canEditPickList } from "@/lib/pick-list/permissions";
import { COACH_LEVEL_ROLE_IDS, ROLES, getRole, isRoleId, normalizeLegacyRole } from "@/lib/roles";

// T-049 (owner decision 2026-12-05): a Team Mentor has no permission differences from a Team Coach. Every place that names `team-coach` for a permission names
// `team-mentor` beside it; these tests fail when one of them is missed (the rules text included).

describe("Team Mentor role", () => {
  it("is a canonical role with its own label, right after Team Coach", () => {
    expect(isRoleId("team-mentor")).toBe(true);
    expect(getRole("team-mentor").label).toBe("Team Mentor");
    const ids = ROLES.map((r) => r.id);
    expect(ids.indexOf("team-mentor")).toBe(ids.indexOf("team-coach") + 1);
    expect(normalizeLegacyRole("team-mentor")).toBe("team-mentor");
    expect(normalizeLegacyRole(" Team-Mentor ")).toBe("team-mentor");
  });

  it("is not the legacy coach value: an unknown spelling is still a Match Scout", () => {
    expect(normalizeLegacyRole("mentor")).toBe("match-scout");
    expect(normalizeLegacyRole("coach")).toBe("team-coach");
  });

  it("opens exactly the restricted pages a Team Coach opens (registry defaults and a stored doc without the role)", () => {
    for (const page of PAGES) expect(page.defaultRoles.includes("team-mentor")).toBe(page.defaultRoles.includes("team-coach"));
    const grants = defaultRoleGrants();
    expect(grants["team-mentor"]).toEqual(grants["team-coach"]);
    expect(grants["team-mentor"].length).toBeGreaterThan(0);
    // A doc saved before the role existed has no entry for it: the mentor still gets the coach defaults.
    const old = parsePageAccess({ roleGrants: { "team-coach": ["team-management"] }, memberOverrides: {} });
    expect(old.roleGrants["team-mentor"]).toEqual(grants["team-coach"]);
  });

  it("is not an admin: the Admin Panel stays closed", () => {
    const mentor = { uid: "u", isAdmin: false, primaryRole: "team-mentor" as const, secondaryRoles: [] };
    expect(canAccessPage(mentor, "team-management", null)).toBe(true);
    expect(canAccessPage(mentor, "admin-panel", null)).toBe(false);
  });

  it("edits the Pick List and the Judge Book like a Team Coach, as a primary or a secondary role", () => {
    expect(PICK_LIST_EDITOR_ROLES.includes("team-mentor")).toBe(PICK_LIST_EDITOR_ROLES.includes("team-coach"));
    for (const roles of [{ primaryRole: "team-mentor" as const, secondaryRoles: [] }, { primaryRole: "match-scout" as const, secondaryRoles: ["team-mentor" as const] }]) {
      expect(canEditPickList({ isAdmin: false, ...roles })).toBe(true);
      expect(canEditJudgeBook({ isAdmin: false, ...roles })).toBe(true);
    }
    expect(canEditPickList({ isAdmin: false, primaryRole: "media", secondaryRoles: [] })).toBe(false);
  });

  it("has the Team Coach dashboard and the same data sources", () => {
    expect(dashboardRegistry["team-mentor"]).toBe(dashboardRegistry["team-coach"]);
    expect(ROLE_SOURCES["team-mentor"]).toEqual(ROLE_SOURCES["team-coach"]);
  });

  it("cannot be picked by a joiner, like the Team Coach", () => {
    expect(NON_REQUESTABLE_ROLES.includes("team-mentor")).toBe(true);
    expect(isRequestableRole("team-mentor")).toBe(false);
  });

  it("COACH_LEVEL_ROLE_IDS names the pair", () => {
    expect([...COACH_LEVEL_ROLE_IDS]).toEqual(["team-coach", "team-mentor"]);
  });
});

describe("firestore.rules", () => {
  const rules = readFileSync(path.resolve(__dirname, "../firestore.rules"), "utf8").split("\n");
  // The legacy-spelling expansion (`team-coach` -> the stored value `coach`) and the Test Account line (T-288: it is given Team Coach powers) name the coach alone.
  const coachLines = rules.filter((line) => line.includes("'team-coach'") && !line.includes("? ['coach']") && !line.includes("hasAny(['test-account'])"));

  it("names the Team Mentor on every line that names the Team Coach", () => {
    expect(coachLines.length).toBeGreaterThanOrEqual(9);
    expect(coachLines.filter((line) => !line.includes("'team-mentor'"))).toEqual([]);
  });

  it("does not treat a Team Mentor as an admin (only the legacy `coach` value is)", () => {
    expect(rules.filter((line) => line.includes("== 'coach'") || line.includes('== "coach"')).every((line) => !line.includes("team-mentor"))).toBe(true);
  });
});
