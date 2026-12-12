import { describe, expect, it } from "vitest";
import type { PracticeSession } from "@/lib/practice-sessions";
import type { ScoutEntry } from "@/lib/scout-entries";
import { RESCOUT_FLAG_ID } from "@/lib/analytics/rescout-flag";
import type { TeamMember } from "@/lib/team-members";
import { buildShowcaseCandidates } from "@/lib/achievements/showcase-data";
import { computeScoutStats } from "@/lib/scout-stats/engine";
import { EMPTY_SHOWCASE_SETTINGS, showcaseFor } from "@/lib/achievements/showcase";

const member = (uid: string, over: Partial<TeamMember> = {}): TeamMember => ({ uid, name: uid, email: `${uid}@x.org`, primaryRole: "match-scout", secondaryRoles: [], isAdmin: false, isOwner: false, ...over });
const session = (id: string, uid: string, over: Partial<PracticeSession> = {}): PracticeSession => ({
  id, teamId: "T1", uid, scoutName: uid, kind: "solo", seasonId: "rebuilt", mode: "trial", difficulty: "medium", libraryMatchId: null, eventCode: null, alliance: "red", robots: [1],
  status: "completed", completedRobots: [1], entryIds: [], accuracy: 90, scoutedTotal: 90, penaltyPoints: 0, officialScore: 100, platform: "pc", flags: [], excluded: false, lobbyId: null,
  pairId: null, startedAt: "2026-01-01T00:00:00.000Z", finishedAt: "2026-01-01T00:10:00.000Z", matchType: null, matchNumber: null, allianceTeams: null, streamUrl: null, streamStartSec: null, streamEndSec: null, ...over,
});
const base = { members: [member("a"), member("b")], entries: [], libraryMatchesById: new Map(), attendance: [], season: { seasonId: "rebuilt", startsAt: null } };

describe("buildShowcaseCandidates", () => {
  it("counts completed sessions of both modes and averages each mode, from the same engine Scout Accuracy uses", () => {
    const sessions = [
      session("1", "a", { accuracy: 80 }),
      session("2", "a", { accuracy: 100 }),
      session("3", "a", { mode: "competitive", accuracy: 70 }),
      session("4", "b", { accuracy: 60 }),
    ];
    const c = buildShowcaseCandidates({ ...base, sessions });
    const a = c.find((x) => x.uid === "a")!;
    expect(a).toMatchObject({ trialAccuracy: 90, competitiveAccuracy: 70, practiceSessions: 3, eventAccuracy: null, eventForms: 0 });
    const direct = computeScoutStats({ category: "trial", members: base.members, sessions, entries: [], libraryMatchesById: new Map(), attendance: [], roleFilter: [], eventFilter: [], rankingBasis: "preserve", realEventScope: { eventCode: null, variant: "plain" }, seasonId: "rebuilt" });
    expect(direct.rows.find((r) => r.uid === "a")?.accuracy).toBe(a.trialAccuracy);
  });

  it("counts only the current game's sessions, and never an excluded or unfinished one", () => {
    const sessions = [
      session("1", "a"),
      session("2", "a", { seasonId: "reefscape" }),
      session("3", "a", { excluded: true }),
      session("4", "a", { status: "in-progress", accuracy: null }),
    ];
    expect(buildShowcaseCandidates({ ...base, sessions }).find((x) => x.uid === "a")?.practiceSessions).toBe(1);
  });

  it("a member with nothing has no accuracy and zero counts (never a 0 percent)", () => {
    const c = buildShowcaseCandidates({ ...base, sessions: [] }).find((x) => x.uid === "b")!;
    expect(c).toEqual({ uid: "b", trialAccuracy: null, competitiveAccuracy: null, eventAccuracy: null, practiceSessions: 0, eventForms: 0 });
  });

  it("feeds the standing: with the defaults a scout needs three sessions, and only the viewer's own rank comes back", () => {
    const sessions = [session("1", "a"), session("2", "a"), session("3", "a"), session("4", "b"), session("5", "b", { accuracy: 50 }), session("6", "b", { accuracy: 50 })];
    const candidates = buildShowcaseCandidates({ ...base, sessions });
    const members = base.members.map((m) => ({ uid: m.uid, primaryRole: m.primaryRole }));
    expect(showcaseFor("a", members, candidates, EMPTY_SHOWCASE_SETTINGS)).toMatchObject({ status: "ranked", rank: 1, of: 2 });
    expect(showcaseFor("b", members, candidates, EMPTY_SHOWCASE_SETTINGS)).toMatchObject({ status: "ranked", rank: 2, of: 2 });
    expect(showcaseFor("a", members, buildShowcaseCandidates({ ...base, sessions: sessions.slice(0, 2) }), EMPTY_SHOWCASE_SETTINGS)).toMatchObject({ status: "needs-sessions", sessions: 2 });
  });

  it("T-234: from the season's start, counts the season's game and practice on related games only", () => {
    const start = Date.parse("2026-05-03T00:00:00Z");
    const season = { seasonId: "biobuzz", startsAt: start };
    const sessions = [
      session("1", "a", { seasonId: "biobuzz", startedAt: "2026-09-10T00:00:00.000Z" }),
      session("2", "a", { seasonId: "charged_up", startedAt: "2026-06-01T00:00:00.000Z" }),
      session("3", "a", { seasonId: "charged_up", startedAt: "2026-04-01T00:00:00.000Z" }),
      session("4", "a", { seasonId: "rebuilt", startedAt: "2026-06-01T00:00:00.000Z" }),
    ];
    const count = (relatedGames: string[]) => buildShowcaseCandidates({ ...base, season, relatedGames, sessions }).find((x) => x.uid === "a")?.practiceSessions;
    expect(count([])).toBe(1);
    expect(count(["charged_up"])).toBe(2);
  });

  it("T-215: leaves out a failed re-scout's alliance (a live, un-dismissed re-scout flag), as Scout Accuracy does", () => {
    const complete = { status: "complete" as const, value: 0.9, scoutedTotal: 90, penaltyPoints: 0, officialScore: 100 };
    const live = (dismissed: boolean | null): ScoutEntry => ({
      id: "e1", uid: "a", teamId: "T1", source: "event", mode: null, formId: "f", formVersion: 1, scoutName: "a", eventCode: "2026arli", matchType: "Qualification", matchNumber: 1,
      teamNumber: 1, values: {}, score: { auto: 0, teleop: 0, endgame: 0, total: 0 }, comments: "", submittedAt: "2026-06-01T00:00:00.000Z", excluded: false,
      autoFlags: dismissed === null ? [] : [{ ruleId: RESCOUT_FLAG_ID, dismissed, detail: "" }], manualFlags: [], accuracy: complete, sessionId: null, libraryMatchId: null,
    });
    const eventAccuracy = (dismissed: boolean | null) =>
      buildShowcaseCandidates({ ...base, sessions: [], entries: [live(dismissed)], seasonOfEntry: () => "rebuilt" }).find((x) => x.uid === "a")?.eventAccuracy;
    expect(eventAccuracy(null)).not.toBeNull();
    expect(eventAccuracy(false)).toBeNull();
    expect(eventAccuracy(true)).toBe(eventAccuracy(null));
  });
});
