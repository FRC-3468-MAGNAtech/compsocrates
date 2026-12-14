import { describe, expect, it } from "vitest";
import { rebuiltDoc } from "@/data/cs/fixtures";
import { csDocToScoutEntry } from "@/data/cs/scouting";
import { ftcDocToScoutEntry } from "@/data/ftc/scouting";
import { ftcDocToPracticeSession } from "@/lib/ftc/practice";
import { isTestEntry } from "@/lib/events/app-testing";
import { formEntryDoc, toFormEntry } from "@/lib/form-entries-model";
import { canAccessPage } from "@/lib/page-access/access";
import { RESTRICTED_PAGES } from "@/lib/page-access/pages";
import { isTestAccount, withCoachPowers } from "@/lib/roles";
import { isTestRecord, setTestAccountWrites, testStamp, withoutTestRecords, writesAreTest } from "@/lib/test-account";

// T-288 (owner decisions 2026-12-13): a Test Account opens every page but the Admin Panel, has a Team Coach's powers, and everything it saves is test data.

describe("Test Account powers", () => {
  it("holds a Team Coach's powers, without writing the role anywhere", () => {
    const person = { primaryRole: "test-account" as const, secondaryRoles: [] };
    expect(withCoachPowers(person, true).secondaryRoles).toEqual(["team-coach"]);
    expect(withCoachPowers(person, false).secondaryRoles).toEqual(["team-coach"]);
    expect(person.secondaryRoles).toEqual([]);
    expect(withCoachPowers({ primaryRole: "match-scout" as const, secondaryRoles: [] }, true).secondaryRoles).toEqual([]);
    expect(isTestAccount({ primaryRole: "match-scout", secondaryRoles: ["test-account"] })).toBe(true);
    expect(isTestAccount(null)).toBe(false);
  });

  it("opens every restricted page, never the Admin Panel", () => {
    const user = { uid: "t1", primaryRole: "test-account" as const, secondaryRoles: [], isAdmin: false, isOwner: false };
    for (const page of RESTRICTED_PAGES) expect(canAccessPage(user, page.id)).toBe(true);
    expect(canAccessPage(user, "admin-panel")).toBe(false);
    const scout = { ...user, primaryRole: "match-scout" as const };
    expect(RESTRICTED_PAGES.some((p) => !canAccessPage(scout, p.id))).toBe(true);
  });
});

describe("Test Account data", () => {
  it("stamps writes only in the program where the person is a Test Account", () => {
    setTestAccountWrites("ftc", true);
    expect(testStamp("ftc")).toEqual({ isTest: true });
    expect(testStamp("frc")).toEqual({});
    expect(writesAreTest("ftc")).toBe(true);
    setTestAccountWrites("ftc", false);
    expect(testStamp("ftc")).toEqual({});
  });

  it("is read back in both programs and left out of the stats sources", () => {
    const root = csDocToScoutEntry("a", { ...rebuiltDoc(), isTest: true })!;
    expect(root.isTest).toBe(true);
    expect(csDocToScoutEntry("b", rebuiltDoc())!.isTest).toBeUndefined();
    expect(ftcDocToScoutEntry("c", { teamId: "F1", uid: "u", isTest: true } as never).isTest).toBe(true);
    expect(ftcDocToPracticeSession("s", { teamId: "F1", uid: "u", kind: "solo", status: "completed", isTest: true }).isTest).toBe(true);
    expect(isTestEntry(root)).toBe(true); // analytics already keep these out (only an admin's App Testing shows them)
    const real = { id: "r" };
    expect(withoutTestRecords([real, { id: "t", isTest: true }])).toEqual([real]);
    const list = [real];
    expect(withoutTestRecords(list)).toBe(list);
    expect(isTestRecord({ isTest: "yes" })).toBe(false);
  });

  it("custom and FTC form entries carry the stamp", () => {
    const input = { scoutName: "T", formId: "f1", formVersion: 1, formType: "custom" as const, eventCode: "2026miket", values: {}, isTest: true };
    const doc = formEntryDoc("T1", "u", input, () => 0);
    expect(doc.isTest).toBe(true);
    expect(formEntryDoc("T1", "u", { ...input, isTest: undefined }, () => 0)).not.toHaveProperty("isTest");
    expect(toFormEntry("x", { ...doc, createdAt: 0, updatedAt: 0 }).isTest).toBe(true);
  });
});
