import { describe, expect, it } from "vitest";
import { PROGRAMS } from "@/config/programs";
import { ADMIN_TAB_IDS } from "@/config/programs/types";
import { activeAdminTab, resolveAdminTabs } from "@/lib/admin/tabs";

// FRC's Admin Panel tab list as it was before the per-program config (the order of the page's label table).
const FRC_BEFORE = ["match-library", "forms", "page-access", "sidebar", "achievements", "recap", "submissions", "entries", "sessions", "match-scout-ids", "practice-session-ids", "rescore", "audit-log", "backups", "applications", "templates", "recovery", "platform-changelog", "platform-credits", "setup-check"];
const PLATFORM = ["applications", "templates", "recovery", "platform-changelog", "platform-credits", "verify-admins", "read-usage"];
const owner = { isPlatformOwner: true, canManageForms: true };
const plainAdmin = { isPlatformOwner: false, canManageForms: true };

describe("admin tab resolver", () => {
  it("FRC is unchanged: every tab in the old order for an owner, platform tabs hidden for an admin, Forms by permission", () => {
    // Memberships build 2 adds ONE id ("verify-admins", a platform tab); with the memberships switch OFF the list an owner sees is exactly the old one.
    expect([...ADMIN_TAB_IDS].filter((t) => t !== "verify-admins" && t !== "account-deletions" && t !== "account-requests" && t !== "read-usage")).toEqual(FRC_BEFORE);
    // The read meter adds ONE platform-owner tab ("read-usage", before Setup Check); nothing else moves.
    expect(resolveAdminTabs(PROGRAMS.frc.admin, owner).filter((t) => t !== "read-usage")).toEqual(FRC_BEFORE);
    expect(resolveAdminTabs(PROGRAMS.frc.admin, owner)).toContain("read-usage");
    expect(resolveAdminTabs(PROGRAMS.ftc.admin, owner)).toContain("read-usage");
    expect(resolveAdminTabs(PROGRAMS.frc.admin, plainAdmin)).not.toContain("read-usage");
    expect(resolveAdminTabs(PROGRAMS.ftc.admin, plainAdmin)).not.toContain("read-usage");
    expect(resolveAdminTabs(PROGRAMS.frc.admin, plainAdmin)).toEqual(FRC_BEFORE.filter((t) => !PLATFORM.includes(t)));
    expect(resolveAdminTabs(PROGRAMS.frc.admin, { isPlatformOwner: false, canManageForms: false })).not.toContain("forms");
    expect(PROGRAMS.frc.admin.platformSettings).toBe(true);
  });

  it("FTC shows every ported tab in FRC's order (Forms, Sessions, Rescore and Backups are the Batch 5b ones; templates live inside Forms; T-007 added Entries, the two ID tools and Setup Check)", () => {
    const ftc = resolveAdminTabs(PROGRAMS.ftc.admin, plainAdmin);
    expect(ftc).toEqual(["match-library", "forms", "page-access", "sidebar", "achievements", "recap", "submissions", "entries", "sessions", "match-scout-ids", "practice-session-ids", "rescore", "audit-log", "backups", "setup-check"]);
    // the shared tabs keep the order FRC has them in
    const frc = resolveAdminTabs(PROGRAMS.frc.admin, plainAdmin);
    expect(frc.filter((t) => ftc.includes(t))).toEqual(ftc);
  });

  it("T-204: the Recap tab (awards and recap dates) shows to every team admin in BOTH programs, right after Achievements", () => {
    for (const id of ["frc", "ftc"] as const) {
      const shown = resolveAdminTabs(PROGRAMS[id].admin, plainAdmin);
      expect(shown.indexOf("recap"), id).toBe(shown.indexOf("achievements") + 1);
      expect(resolveAdminTabs(PROGRAMS[id].admin, { ...owner, teamless: true }), id).not.toContain("recap");
    }
  });

  it("Forms follows the permission to manage forms in both programs", () => {
    const noForms = { isPlatformOwner: false, canManageForms: false };
    expect(resolveAdminTabs(PROGRAMS.ftc.admin, noForms)).not.toContain("forms");
    expect(resolveAdminTabs(PROGRAMS.frc.admin, noForms)).not.toContain("forms");
  });

  it("T-007: Template Review and Recovery show to a platform owner only, in both programs and in the same place (after Team Applications), and an admin sees the four T-007 tabs", () => {
    for (const id of ["frc", "ftc"] as const) {
      const shown = resolveAdminTabs(PROGRAMS[id].admin, owner);
      expect(shown.indexOf("templates"), id).toBe(shown.indexOf("applications") + 1);
      expect(shown.indexOf("recovery"), id).toBe(shown.indexOf("templates") + 1);
      for (const tab of ["templates", "recovery"]) expect(resolveAdminTabs(PROGRAMS[id].admin, plainAdmin), `${id} ${tab}`).not.toContain(tab);
    }
    expect(resolveAdminTabs(PROGRAMS.ftc.admin, owner)).toEqual(resolveAdminTabs(PROGRAMS.frc.admin, owner));
    const shown = resolveAdminTabs(PROGRAMS.ftc.admin, owner);
    for (const tab of ["entries", "match-scout-ids", "practice-session-ids", "setup-check"]) {
      expect(shown, tab).toContain(tab);
      expect(resolveAdminTabs(PROGRAMS.ftc.admin, plainAdmin), tab).toContain(tab);
    }
  });

  it("T-007: the platform owner's settings card (the Accept team applications switch, one flag for both programs) shows in BOTH programs, and team applications are on in both", () => {
    for (const id of ["frc", "ftc"] as const) {
      expect(PROGRAMS[id].admin.platformSettings, id).toBe(true);
      expect(PROGRAMS[id].connection.features.applications, id).toBe(true);
    }
  });

  it("Memberships build 3: the shared Applications panel is in BOTH programs' lists, for the platform owner only; a teamless owner sees the platform tabs only", () => {
    for (const id of ["frc", "ftc"] as const) {
      expect(resolveAdminTabs(PROGRAMS[id].admin, owner)).toContain("applications");
      expect(resolveAdminTabs(PROGRAMS[id].admin, { ...owner, isPlatformOwner: false })).not.toContain("applications");
      const teamless = resolveAdminTabs(PROGRAMS[id].admin, { ...owner, teamless: true });
      expect(teamless).toContain("applications");
      for (const tab of teamless) expect(PLATFORM.includes(tab), tab).toBe(true);
    }
  });

  it("Session 7: the owner's Changelog and Credits tabs are in BOTH programs' lists, in the same order, shown to the platform owner only", () => {
    for (const id of ["frc", "ftc"] as const) {
      const shown = resolveAdminTabs(PROGRAMS[id].admin, owner);
      expect(shown, id).toContain("platform-changelog");
      expect(shown.indexOf("platform-credits"), id).toBe(shown.indexOf("platform-changelog") + 1); // adjacent, Changelog first, in each program
      const plain = resolveAdminTabs(PROGRAMS[id].admin, plainAdmin);
      expect(plain).not.toContain("platform-changelog");
      expect(plain).not.toContain("platform-credits");
    }
  });

  it("Memberships build 2: 'Verify admins' is a platform tab in BOTH programs' lists, shown to the platform owner only and only while the memberships switch is ON", () => {
    for (const id of ["frc", "ftc"] as const) {
      expect(PROGRAMS[id].admin.tabs, id).toContain("verify-admins");
      expect(resolveAdminTabs(PROGRAMS[id].admin, owner), id).not.toContain("verify-admins"); // switch missing = OFF
      expect(resolveAdminTabs(PROGRAMS[id].admin, { ...owner, membershipsEnabled: false }), id).not.toContain("verify-admins");
      const on = resolveAdminTabs(PROGRAMS[id].admin, { ...owner, membershipsEnabled: true });
      expect(on, id).toContain("verify-admins");
      expect(on.indexOf("verify-admins"), id).toBe(on.indexOf("platform-credits") + 1);
      expect(resolveAdminTabs(PROGRAMS[id].admin, { ...plainAdmin, membershipsEnabled: true }), id).not.toContain("verify-admins");
    }
  });

  it("opens the first shown tab when the wanted one is not shown", () => {
    const ftc = resolveAdminTabs(PROGRAMS.ftc.admin, plainAdmin);
    expect(activeAdminTab(ftc, null)).toBe("match-library");
    expect(activeAdminTab(ftc, "recovery")).toBe("match-library");
    expect(activeAdminTab(ftc, "rescore")).toBe("rescore");
    expect(activeAdminTab(ftc, "sidebar")).toBe("sidebar");
    expect(activeAdminTab([], "sidebar")).toBeNull();
  });
});

describe("FTC admin connection", () => {
  it("/admin is connected and the library flag is on; live and lobby are on too (Batch 6: they read by path, never by collection group)", () => {
    expect(PROGRAMS.ftc.connection.paths).toContain("/admin");
    expect(PROGRAMS.ftc.connection.features.library).toBe(true);
    for (const on of ["live", "lobby"] as const) expect(PROGRAMS.ftc.connection.features[on], on).toBe(true);
  });
});

describe("Memberships build 4: the Account deletions tab", () => {
  it("is in BOTH programs' tab lists and is a platform tab; it is hidden until the deletion switch is ON, and for anyone who is not a platform owner", () => {
    for (const id of ["frc", "ftc"] as const) {
      expect(PROGRAMS[id].admin.tabs).toContain("account-deletions");
      expect(resolveAdminTabs(PROGRAMS[id].admin, owner)).not.toContain("account-deletions");
      expect(resolveAdminTabs(PROGRAMS[id].admin, { ...owner, accountDeletionEnabled: true })).toContain("account-deletions");
      expect(resolveAdminTabs(PROGRAMS[id].admin, { ...plainAdmin, accountDeletionEnabled: true })).not.toContain("account-deletions");
      expect(resolveAdminTabs(PROGRAMS[id].admin, { ...owner, accountDeletionEnabled: true, teamless: true })).toContain("account-deletions");
    }
  });
});
