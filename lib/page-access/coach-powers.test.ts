import { describe, expect, it } from "vitest";
import { canAccessPage, defaultPageAccessConfig, hasCoachPowers, parsePageAccess, samePageAccess, setMemberCoachPowers, setMemberPageState, type AccessUser } from "@/lib/page-access/access";
import { withCoachPowers } from "@/lib/roles";

const mentor: AccessUser = { uid: "m1", isAdmin: false, primaryRole: "team-mentor", secondaryRoles: [] };

describe("withCoachPowers (T-221)", () => {
  it("leaves a person unchanged while their Team Coach powers are on, or when they are not a Team Mentor", () => {
    expect(withCoachPowers(mentor, true)).toBe(mentor);
    const scout = { primaryRole: "lead-scout" as const, secondaryRoles: [] };
    expect(withCoachPowers(scout, false)).toBe(scout);
  });

  it("reads every Team Mentor role as Match Scout when they are off, keeping the other roles", () => {
    expect(withCoachPowers(mentor, false)).toMatchObject({ primaryRole: "match-scout", secondaryRoles: [] });
    expect(withCoachPowers({ primaryRole: "lead-scout" as const, secondaryRoles: ["team-mentor" as const, "media" as const] }, false)).toEqual({ primaryRole: "lead-scout", secondaryRoles: ["match-scout", "media"] });
    expect(withCoachPowers({ primaryRole: "team-mentor" as const, secondaryRoles: ["match-scout" as const, "lead-scout" as const] }, false)).toEqual({ primaryRole: "match-scout", secondaryRoles: ["lead-scout"] });
  });
});

describe("Page Access: the per-person Team Coach powers switch (T-221)", () => {
  it("is on by default and turns off and on for one member only", () => {
    const base = defaultPageAccessConfig();
    expect(hasCoachPowers(base, "m1")).toBe(true);
    const off = setMemberCoachPowers(base, "m1", false);
    expect(hasCoachPowers(off, "m1")).toBe(false);
    expect(hasCoachPowers(off, "m2")).toBe(true);
    expect(samePageAccess(base, off)).toBe(false);
    const back = setMemberCoachPowers(off, "m1", true);
    expect(back.memberOverrides.m1).toBeUndefined();
    expect(samePageAccess(base, back)).toBe(true);
  });

  it("survives a stored round trip and page grants for the same member", () => {
    const off = setMemberCoachPowers(defaultPageAccessConfig(), "m1", false);
    const reread = parsePageAccess(JSON.parse(JSON.stringify({ roleGrants: off.roleGrants, memberOverrides: off.memberOverrides })));
    expect(hasCoachPowers(reread, "m1")).toBe(false);
    const granted = setMemberPageState(reread, "m1", "scout-accuracy", "grant");
    expect(hasCoachPowers(granted, "m1")).toBe(false);
    const cleared = setMemberPageState(granted, "m1", "scout-accuracy", "default");
    expect(hasCoachPowers(cleared, "m1")).toBe(false);
  });

  it("closes the Team Mentor's coach pages when off: they open what a Match Scout opens", () => {
    const base = defaultPageAccessConfig();
    expect(canAccessPage(mentor, "team-management", base)).toBe(true);
    const off = setMemberCoachPowers(base, "m1", false);
    expect(canAccessPage(mentor, "team-management", off)).toBe(false);
    expect(canAccessPage(mentor, "scout-accuracy", off)).toBe(canAccessPage({ ...mentor, primaryRole: "match-scout" }, "scout-accuracy", base));
    // an explicit grant still opens a page for them
    expect(canAccessPage(mentor, "team-management", setMemberPageState(off, "m1", "team-management", "grant"))).toBe(true);
  });
});
