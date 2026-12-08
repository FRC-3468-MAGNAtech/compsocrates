import { describe, expect, it } from "vitest";
import { highAccuracyPracticeSessions } from "@/lib/analytics/accuracy-verification";
import type { AnalyticsEntry } from "@/lib/analytics/entries";
import { toAnalyticsEntry } from "@/lib/analytics/entries";
import { flagFailedRescouts, rescoutChecks, scoutRescoutMarks, withFailedPracticeSessions } from "@/lib/analytics/rescout-checks";
import { RESCOUT_FLAG_ID } from "@/lib/analytics/rescout-flag";
import { groupRescouts, rescoutGroupKey, toRescout } from "@/lib/analytics/rescouts";
import type { ScoutEntry } from "@/lib/scout-entries";

// T-198: practice sessions are verified like real-event matches. The unit is ONE practice session's alliance (a library match can be practice-scouted many times).

/** An entry for robot `team` in qualification 5 of 2026arli on the red alliance, scoring `total`. */
const entry = (id: string, team: number, uid: string, total: number, o: Partial<ScoutEntry> = {}): ScoutEntry =>
  ({
    id, teamId: "T1", uid, source: "practice", mode: "trial", formId: "rebuilt", formVersion: 1, scoutName: `Scout ${uid}`, eventCode: "2026arli", matchType: "Qualification", matchNumber: 5,
    teamNumber: team, values: {}, score: { auto: 0, teleop: total, endgame: 0, total }, comments: "", alliance: "red", submittedAt: "2026-03-01T10:00:00.000Z", excluded: false,
    autoFlags: [], manualFlags: [], accuracy: null, sessionId: "ps1", libraryMatchId: "lib-q5", ...o,
  }) as ScoutEntry;

/** One scout's practice session ps1 over the whole red alliance (robots 1, 2, 3), plus a live entry of the same match. */
const session = [entry("p1", 1, "u1", 40), entry("p2", 2, "u1", 30), entry("p3", 3, "u1", 30)];
const liveSameMatch = entry("live1", 1, "u7", 40, { source: "event", mode: null, sessionId: null, accuracy: { status: "complete", value: 1, scoutedTotal: 100, penaltyPoints: 0, officialScore: 100 } });

const rescout = (team: number, scoutedScore: number, o: Record<string, unknown> = {}) =>
  toRescout(`r${team}`, { teamId: "T1", eventKey: "2026arli", matchKey: "q5", alliance: "red", teamNumber: team, status: "submitted", scoutedScore, officialScore: 100, penaltyPoints: 0, submittedAt: 1000, practiceSessionId: "rs1", originalSessionId: "ps1", originalAccuracy: 100, ...o });

const analytics = (e: ScoutEntry, accuracy: number | null = 90, excluded = false): AnalyticsEntry => ({ ...e, allianceAccuracy: accuracy, isExcluded: excluded });

describe("T-198 practice re-scout groups", () => {
  it("keys a practice re-scout by its session, apart from a live re-scout of the same match", () => {
    expect(rescoutGroupKey("2026arli", "q5", "red", "ps1")).toBe("2026arli::q5::red::session:ps1");
    expect(rescoutGroupKey("2026arli", "q5", "red")).toBe("2026arli::q5::red");
    const groups = groupRescouts([rescout(1, 40), rescout(2, 30), rescout(3, 30), rescout(1, 40, { originalSessionId: "" })]);
    expect([...groups.keys()].sort()).toEqual(["2026arli::q5::red", "2026arli::q5::red::session:ps1"]);
    expect(groups.get("2026arli::q5::red::session:ps1")).toMatchObject({ complete: true, accuracy: 100, originalSessionId: "ps1" });
  });

  it("passes against the session's own robot scores (not the live entry) and credits the session's scout on its own mode's tab", () => {
    const checks = rescoutChecks([rescout(1, 40), rescout(2, 30), rescout(3, 30)], [...session, liveSameMatch]);
    const check = checks.get("2026arli::q5::red::session:ps1")!;
    expect(check).toMatchObject({ sessionId: "ps1", mode: "trial", scoutIds: ["u1"] });
    expect(check.verdict.status).toBe("passed");
    expect(check.entryIds.sort()).toEqual(["p1", "p2", "p3"]);
    expect(scoutRescoutMarks(checks, "trial").get("u1")).toEqual({ verified: 1, flagged: [] });
    expect(scoutRescoutMarks(checks, "competitive").size).toBe(0);
    expect(scoutRescoutMarks(checks).size).toBe(0);
  });

  it("a failed check flags the session's entries and leaves the session out of practice accuracy, until the flag is dismissed", () => {
    const failing = [rescout(1, 60), rescout(2, 20), rescout(3, 20)];
    expect(rescoutChecks(failing, session).get("2026arli::q5::red::session:ps1")!.verdict.status).toBe("failed");
    const flagged = flagFailedRescouts([...session, liveSameMatch], failing, undefined, () => false);
    expect(flagged.filter((e) => e.autoFlags.some((f) => f.ruleId === RESCOUT_FLAG_ID)).map((e) => e.id).sort()).toEqual(["p1", "p2", "p3"]);
    const sessions = [{ id: "ps1", excluded: false }, { id: "ps2", excluded: false }];
    expect(withFailedPracticeSessions(sessions, flagged)).toEqual([{ id: "ps1", excluded: true }, { id: "ps2", excluded: false }]);
    const dismissed = flagFailedRescouts(session, failing, undefined, () => true);
    expect(withFailedPracticeSessions(sessions, dismissed)).toBe(sessions);
    // Analytics leaves the flagged practice entries out of stats too.
    const stats = { accuracy: 90, excluded: false, scoutedTotal: 90, penaltyPoints: 0, officialScore: 100 };
    expect(toAnalyticsEntry(flagged.find((e) => e.id === "p1")!, stats).isExcluded).toBe(true);
    expect(toAnalyticsEntry(dismissed.find((e) => e.id === "p1")!, stats).isExcluded).toBe(false);
  });
});

describe("highAccuracyPracticeSessions (T-198)", () => {
  const name = () => "Arkansas";

  it("offers one card per session with every robot scouted and 75% or more, labelled with its mode", () => {
    const rows = highAccuracyPracticeSessions(session.map((e) => analytics(e)), new Set(), name, 3);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ key: "practice::ps1", sessionId: "ps1", eventKey: "2026arli", matchKey: "q5", matchAccuracy: 90, alliances: [{ alliance: "red", teams: [1, 2, 3], scouts: ["Scout u1"], accuracy: 90 }] });
    expect(rows[0].matchLabel).toContain("Trial practice session");
  });

  it("leaves out a session below 75%, a partial alliance, a re-scout session, a session a lead excluded, and live entries", () => {
    expect(highAccuracyPracticeSessions(session.map((e) => analytics(e, 74)), new Set(), name, 3)).toEqual([]);
    expect(highAccuracyPracticeSessions(session.slice(0, 2).map((e) => analytics(e)), new Set(), name, 3)).toEqual([]);
    expect(highAccuracyPracticeSessions(session.map((e) => analytics(e)), new Set(["ps1"]), name, 3)).toEqual([]);
    expect(highAccuracyPracticeSessions(session.map((e) => analytics(e, 90, true)), new Set(), name, 3)).toEqual([]);
    expect(highAccuracyPracticeSessions([analytics(liveSameMatch, 100)], new Set(), name, 3)).toEqual([]);
  });

  it("keeps a session left out only by a failed re-scout, so it can be re-scouted again", () => {
    const flagged = session.map((e) => analytics({ ...e, autoFlags: [{ ruleId: RESCOUT_FLAG_ID, dismissed: false, detail: "" }] }, 90, true));
    expect(highAccuracyPracticeSessions(flagged, new Set(), name, 3)).toHaveLength(1);
  });
});
