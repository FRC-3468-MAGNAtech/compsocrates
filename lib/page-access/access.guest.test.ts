import { describe, expect, it } from "vitest";
import { accessiblePages, canAccessPage, explainAccess, openRestrictionsOf, parsePageAccess, rolePageCount, sanitizeOpenRestrictions, setOpenRestriction, type AccessUser, type PageAccessConfig } from "./access";
import { ALWAYS_ON_PAGES, RESTRICTABLE_OPEN_PAGES, ROLE_DEFAULT_OPEN_RESTRICTIONS, pageForPath } from "./pages";
import { isRequestableRole } from "@/lib/memberships/flows";
import { ROLES } from "@/lib/roles";

// T-048: a guest account is for practice scouting only. Every restrictable open page starts closed to the role (a code-level default), the always-on pages and its own accuracy page stay
// open to it, and an admin can still change that per role; an unrelated role is unaffected.

const user = (over: Partial<AccessUser> = {}): AccessUser => ({ uid: "u1", isAdmin: false, isOwner: false, primaryRole: "guest", secondaryRoles: [], ...over });
const ids = (u: AccessUser, cfg?: PageAccessConfig | null) => accessiblePages(u, cfg).map((p) => p.id).sort();

describe("the guest role", () => {
  it("exists, is labelled Guest Scout and cannot be asked for by a joiner", () => {
    expect(ROLES.find((r) => r.id === "guest")?.label).toBe("Guest Scout");
    expect(isRequestableRole("guest")).toBe(false);
  });

  it("by default reaches the always-on pages and the guest accuracy page, and nothing else", () => {
    const expected = [...Object.keys(ALWAYS_ON_PAGES), "guest-scout-accuracy"].sort();
    for (const cfg of [undefined, null, { roleGrants: {}, memberOverrides: {} }, parsePageAccess(undefined), parsePageAccess({})]) expect(ids(user(), cfg)).toEqual(expected);
  });

  it("cannot open the team's Scout Accuracy, Match Scout form or Analytics", () => {
    for (const id of ["scout-accuracy", "match-scout-form", "analytics", "my-scouting", "people", "achievements", "admin-panel"]) expect(canAccessPage(user(), id, null), id).toBe(false);
  });

  it("the guest page is its own page: a longer route than Scout Accuracy's", () => {
    expect(pageForPath("/scout-accuracy/guests")?.id).toBe("guest-scout-accuracy");
    expect(pageForPath("/scout-accuracy")?.id).toBe("scout-accuracy");
  });

  it("leads and coaches open the guest page too; a Match Scout does not", () => {
    for (const role of ["lead-scout", "team-coach", "team-mentor"] as const) expect(canAccessPage(user({ primaryRole: role }), "guest-scout-accuracy", null), role).toBe(true);
    expect(canAccessPage(user({ primaryRole: "match-scout" }), "guest-scout-accuracy", null)).toBe(false);
  });

  it("an admin account opens everything, whatever its role", () => {
    expect(canAccessPage(user({ isAdmin: true }), "match-scout-form", null)).toBe(true);
  });

  it("a person with another role as well opens what that role opens", () => {
    expect(canAccessPage(user({ secondaryRoles: ["match-scout"] }), "match-scout-form", null)).toBe(true);
  });

  it("no other role starts with anything closed", () => {
    expect(Object.keys(ROLE_DEFAULT_OPEN_RESTRICTIONS)).toEqual(["guest"]);
    expect(canAccessPage(user({ primaryRole: "media" }), "match-scout-form", null)).toBe(true);
  });
});

describe("an admin can open a page for guests", () => {
  const base = parsePageAccess(undefined);
  it("opening one page stores the rest of the default list, and that page is then open", () => {
    const next = setOpenRestriction(base, "guest", "match-list", false);
    expect(openRestrictionsOf(next, "guest")).toHaveLength(RESTRICTABLE_OPEN_PAGES.length - 1);
    expect(explainAccess(user(), "match-list", next).allowed).toBe(true);
    expect(explainAccess(user(), "analytics", next).allowed).toBe(false);
  });
  it("opening every page is kept as an empty stored list (not read back as the default), through a save and a read", () => {
    let cfg = base;
    for (const p of RESTRICTABLE_OPEN_PAGES) cfg = setOpenRestriction(cfg, "guest", p.id, false);
    expect(cfg.openRestrictions?.guest).toEqual([]);
    const stored = JSON.parse(JSON.stringify({ ...cfg, openRestrictions: sanitizeOpenRestrictions(cfg.openRestrictions) }));
    const read = parsePageAccess(stored);
    expect(openRestrictionsOf(read, "guest")).toEqual([]);
    expect(explainAccess(user(), "analytics", read).allowed).toBe(true);
  });
  it("closing a page for another role still stores nothing when the list empties", () => {
    const closed = setOpenRestriction(base, "media", "match-list", true);
    expect(closed.openRestrictions?.media).toEqual(["match-list"]);
    expect(setOpenRestriction(closed, "media", "match-list", false).openRestrictions).toBeUndefined();
  });
  it("the page count the Admin Panel warns on: a guest reaches one page by default", () => {
    expect(rolePageCount(base, "guest")).toBe(1);
  });
});
