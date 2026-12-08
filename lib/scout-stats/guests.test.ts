import { describe, expect, it } from "vitest";
import type { PracticeSession } from "@/lib/practice-sessions";
import type { ScoutEntry } from "@/lib/scout-entries";
import type { TeamMember } from "@/lib/team-members";
import { cleanGuestName, guestKey, guestLeaderboard, isGuestMember, myScoutingGuestScope, splitGuests } from "./guests";

const member = (uid: string, over: Partial<TeamMember> = {}): TeamMember => ({ uid, name: uid, email: `${uid}@x.org`, primaryRole: "match-scout", secondaryRoles: [], isAdmin: false, isOwner: false, ...over });
const session = (id: string, uid: string, over: Partial<PracticeSession> = {}): PracticeSession =>
  ({
    id, teamId: "T1", uid, scoutName: uid, kind: "solo", seasonId: "rebuilt", mode: "trial", difficulty: "medium", libraryMatchId: null, eventCode: null, alliance: "red", robots: [1],
    status: "completed", completedRobots: [1], entryIds: [], accuracy: 90, scoutedTotal: 90, penaltyPoints: 0, officialScore: 100, platform: "pc", flags: [], excluded: false, lobbyId: null,
    pairId: null, startedAt: "2026-01-01T00:00:00.000Z", finishedAt: "2026-01-01T00:10:00.000Z", matchType: null, matchNumber: null, allianceTeams: null, streamUrl: null, streamStartSec: null, streamEndSec: null, ...over,
  }) as PracticeSession;
const entry = (id: string, uid: string) => ({ id, uid }) as unknown as ScoutEntry;

describe("who is a guest", () => {
  it("an account whose primary role is guest; a secondary guest role does not make one", () => {
    expect(isGuestMember(member("g", { primaryRole: "guest" }))).toBe(true);
    expect(isGuestMember(member("a", { secondaryRoles: ["guest"] }))).toBe(false);
  });
});

describe("splitGuests", () => {
  const members = [member("a"), member("g", { primaryRole: "guest" })];
  const sessions = [session("1", "a"), session("2", "g"), session("3", "ghost")];
  const entries = [entry("e1", "a"), entry("e2", "g")];
  it("takes guest accounts out of the team's numbers and keeps them for the guest page", () => {
    const { team, guests } = splitGuests(members, sessions, entries);
    expect(team.members.map((m) => m.uid)).toEqual(["a"]);
    expect(team.sessions.map((s) => s.id)).toEqual(["1", "3"]);
    expect(team.entries.map((e) => e.id)).toEqual(["e1"]);
    expect(guests.members.map((m) => m.uid)).toEqual(["g"]);
    expect(guests.sessions.map((s) => s.id)).toEqual(["2"]);
    expect(guests.entries.map((e) => e.id)).toEqual(["e2"]);
  });
  it("with no guest on the roster the very same arrays come back (nothing is copied)", () => {
    const only = [member("a")];
    const { team, guests } = splitGuests(only, sessions, entries);
    expect(team.members).toBe(only);
    expect(team.sessions).toBe(sessions);
    expect(guests.sessions).toEqual([]);
  });
});

describe("typed names", () => {
  it("one person however the name is spaced or cased", () => {
    expect(guestKey("  Ada   Lovelace ")).toBe(guestKey("ada lovelace"));
    expect(guestKey("   ")).toBe("");
  });
  it("is stored as one clean line of at most 40 characters, with no angle brackets or control characters", () => {
    expect(cleanGuestName("  Ada\n\tLovelace <b>  ")).toBe("Ada Lovelace b");
    expect(cleanGuestName("x".repeat(60))).toHaveLength(40);
    expect(cleanGuestName("   ")).toBe("");
  });
});

describe("guestLeaderboard", () => {
  const g = (id: string, name: string, over: Partial<PracticeSession> = {}) => session(id, "guest1", { scoutName: name, ...over });
  it("groups by the typed name, averages the sessions that count, and ranks best first", () => {
    const rows = guestLeaderboard(
      [g("1", "Ada", { accuracy: 80 }), g("2", " ada ", { accuracy: 100 }), g("3", "Ben", { accuracy: 95 }), g("4", "Ada", { accuracy: 0, excluded: true })],
      { mode: "trial", seasonId: "rebuilt" }
    );
    expect(rows.map((r) => [r.name, r.sessions, r.accuracy])).toEqual([["Ben", 1, 95], ["Ada", 3, 90]]);
  });
  it("shows the name typed most recently", () => {
    const rows = guestLeaderboard([g("1", "ada", { finishedAt: "2026-01-01T00:00:00.000Z" }), g("2", " ADA  ", { finishedAt: "2026-02-01T00:00:00.000Z" })], { mode: "trial", seasonId: null });
    expect(rows.map((r) => r.name)).toEqual(["ADA"]);
  });
  it("counts only completed solo sessions of the chosen mode and game; a missing accuracy is not a 0", () => {
    const rows = guestLeaderboard(
      [g("1", "Ada"), g("2", "Ada", { mode: "competitive" }), g("3", "Ada", { seasonId: "reefscape" }), g("4", "Ada", { status: "in-progress", accuracy: null }), g("5", "Ada", { kind: "live" }), g("6", "Cy", { accuracy: null })],
      { mode: "trial", seasonId: "rebuilt" }
    );
    expect(rows.map((r) => [r.name, r.sessions, r.accuracy])).toEqual([["Ada", 1, 90], ["Cy", 1, null]]);
  });
  it("an empty typed name is not a row, and every game counts when no game is chosen", () => {
    const rows = guestLeaderboard([g("1", "   "), g("2", "Ada", { seasonId: "reefscape" })], { mode: "trial", seasonId: null });
    expect(rows.map((r) => r.name)).toEqual(["Ada"]);
  });
});

describe("myScoutingGuestScope (T-218)", () => {
  it("leaves guest accounts out for a team member, keeps them for a guest viewer, and leaves them out with no profile yet", () => {
    expect(myScoutingGuestScope(member("a"))).toBe("exclude");
    expect(myScoutingGuestScope(member("g", { primaryRole: "guest" }))).toBe("include");
    expect(myScoutingGuestScope(null)).toBe("exclude");
  });
});
