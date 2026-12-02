import { describe, expect, it } from "vitest";
import { EMPTY_ROLES, type MembershipDoc } from "@/lib/memberships/model";
import type { TeamMember } from "@/lib/team-members";
import { formerMemberNote, formerMemberOf, withPerson } from "./past-member";

const membership = (o: Partial<MembershipDoc> = {}): MembershipDoc => ({
  ...EMPTY_ROLES,
  uid: "u1",
  teamId: "t1",
  name: "Ada Lovelace",
  status: "past",
  origin: "verified",
  joinedAt: 1_700_000_000_000,
  leftAt: 1_710_000_000_000,
  endedBy: "admin",
  updatedAt: 1_710_000_000_000,
  role: "match-scout",
  ...o,
});
const member = (uid: string): TeamMember => ({ uid, name: uid, email: "", primaryRole: "match-scout", secondaryRoles: [], isAdmin: false, isOwner: false });

describe("formerMemberOf", () => {
  it("turns a past membership of this person and team into a roster-shaped member with the name and role at the time", () => {
    const m = formerMemberOf(membership({ role: "lead-scout", secondaryRoles: ["pit-scout"] }), "u1", "t1");
    expect(m).toMatchObject({ uid: "u1", name: "Ada Lovelace", email: "", primaryRole: "lead-scout", secondaryRoles: ["pit-scout"], isAdmin: false, isOwner: false });
  });

  it("is null for an active membership, another person, another team or nothing", () => {
    expect(formerMemberOf(membership({ status: "active" }), "u1", "t1")).toBeNull();
    expect(formerMemberOf(membership(), "u2", "t1")).toBeNull();
    expect(formerMemberOf(membership(), "u1", "t2")).toBeNull();
    expect(formerMemberOf(null, "u1", "t1")).toBeNull();
    expect(formerMemberOf(undefined, "u1", "t1")).toBeNull();
  });

  it("never carries an email and falls back to a neutral name", () => {
    expect(formerMemberOf(membership({ name: "" }), "u1", "t1")?.name).toBe("Member");
  });
});

describe("withPerson", () => {
  it("adds a person who is not on the roster, once", () => {
    const roster = [member("a"), member("b")];
    expect(withPerson(roster, member("c")).map((m) => m.uid)).toEqual(["a", "b", "c"]);
    expect(roster).toHaveLength(2); // the input is not changed
  });

  it("keeps the roster as it is when the person is already on it", () => {
    const roster = [member("a"), member("b")];
    expect(withPerson(roster, member("b"))).toBe(roster);
  });
});

describe("formerMemberNote", () => {
  it("says removed only for an admin removal, and keeps the date", () => {
    expect(formerMemberNote({ endedBy: "admin", leftAt: 5 })).toEqual({ how: "removed", leftAt: 5 });
    expect(formerMemberNote({ endedBy: "self", leftAt: 5 })).toEqual({ how: "left", leftAt: 5 });
    expect(formerMemberNote({ endedBy: null, leftAt: null })).toEqual({ how: "left", leftAt: null });
    expect(formerMemberNote({ endedBy: "self", leftAt: 0 })).toEqual({ how: "left", leftAt: null });
  });
});
