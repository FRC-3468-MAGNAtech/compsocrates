import { describe, expect, it } from "vitest";
import { RESCOUT_FLAG_ID, isRescoutExcluded } from "@/lib/analytics/rescout-flag";
import { applyRescoutChecks, flagFailedRescouts, liftVerifiedRescouts, rescoutChecks, scoutRescoutMarks, verifiedEntryIds, withRescoutFlags, type AllianceCheck } from "@/lib/analytics/rescout-checks";
import { showsVerifiedCheck } from "@/components/analytics/verified-check";
import { toRescout } from "@/lib/analytics/rescouts";
import type { ScoutEntry } from "@/lib/scout-entries";

/** A live match-scout entry for robot `team` in qualification 5 of 2026arli, scouted by `uid`, scoring `total`, in an alliance whose accuracy is `accuracy` percent. */
const live = (id: string, team: number, uid: string, total: number, o: Partial<ScoutEntry> = {}, accuracy = 100): ScoutEntry =>
  ({
    id,
    teamId: "T1",
    uid,
    source: "event",
    mode: null,
    formId: "rebuilt",
    formVersion: 1,
    scoutName: `Scout ${uid}`,
    eventCode: "2026arli",
    matchType: "Qualification",
    matchNumber: 5,
    teamNumber: team,
    score: { auto: 0, teleop: total, endgame: 0, total },
    comments: "",
    alliance: "red",
    submittedAt: "2026-03-01T10:00:00.000Z",
    excluded: false,
    autoFlags: [],
    manualFlags: [],
    accuracy: { status: "complete", value: accuracy / 100, scoutedTotal: 0, penaltyPoints: 0, officialScore: 100 },
    sessionId: null,
    libraryMatchId: null,
    ...o,
  }) as ScoutEntry;

const rescoutRow = (team: number, scoutedScore: number, o: Record<string, unknown> = {}) =>
  toRescout(`r${team}-${o.submittedAt ?? 1000}`, {
    teamId: "T1",
    eventKey: "2026arli",
    matchKey: "q5",
    alliance: "red",
    teamNumber: team,
    status: "submitted",
    scoutedScore,
    officialScore: 100,
    penaltyPoints: 0,
    submittedAt: 1000,
    ...o,
  });

const entries = [
  live("e1", 1, "u1", 40),
  live("e2", 2, "u2", 30),
  live("e3", 3, "u3", 30),
  live("blue", 9, "u9", 50, { alliance: "blue" }),
  live("other-match", 1, "u1", 40, { matchNumber: 6 }),
];

describe("rescoutChecks", () => {
  it("passes an identical re-scout (live accuracy 100, re-scout 100)", () => {
    const checks = rescoutChecks([rescoutRow(1, 40), rescoutRow(2, 30), rescoutRow(3, 30)], entries);
    const check = checks.get("2026arli::q5::red")!;
    expect(check.verdict).toMatchObject({ status: "passed", required: 95, similarity: 100, originalAccuracy: 100, rescoutAccuracy: 100 });
    expect(check.entryIds.sort()).toEqual(["e1", "e2", "e3"]);
    expect(check.scoutIds.sort()).toEqual(["u1", "u2", "u3"]);
  });

  it("judges an alliance whose live entries record no alliance (a match added by hand, T-379)", () => {
    const noAlliance = entries.map((e) => (e.id === "blue" ? e : { ...e, alliance: undefined }));
    const check = rescoutChecks([rescoutRow(1, 40), rescoutRow(2, 30), rescoutRow(3, 30)], noAlliance).get("2026arli::q5::red")!;
    expect(check.verdict).toMatchObject({ status: "passed", similarity: 100 });
    expect(check.scoutIds.sort()).toEqual(["u1", "u2", "u3"]);
  });

  it("prefers the live accuracy stored on the request over the entries", () => {
    const stored = { originalAccuracy: 90, originalScoutIds: ["u1", "u2", "u3", "lead"] };
    const check = rescoutChecks([rescoutRow(1, 40, stored), rescoutRow(2, 30, stored), rescoutRow(3, 30, stored)], entries).get("2026arli::q5::red")!;
    expect(check.verdict.originalAccuracy).toBe(90);
    expect(check.verdict.required).toBe(85);
    expect(check.scoutIds).toContain("lead");
  });

  it("fails a dissimilar re-scout and judges a repeat re-scout on the newest session", () => {
    const first = [rescoutRow(1, 20, { submittedAt: 1000 }), rescoutRow(2, 30, { submittedAt: 1000 }), rescoutRow(3, 50, { submittedAt: 1000 })];
    expect(rescoutChecks(first, entries).get("2026arli::q5::red")!.verdict.status).toBe("failed");
    const again = [...first, rescoutRow(1, 40, { submittedAt: 2000 }), rescoutRow(2, 30, { submittedAt: 2000 }), rescoutRow(3, 30, { submittedAt: 2000 })];
    expect(rescoutChecks(again, entries).get("2026arli::q5::red")!.verdict.status).toBe("passed");
  });

  it("ignores pending requests and leaves other matches and the other alliance out of the entry list", () => {
    expect(rescoutChecks([toRescout("p", { teamId: "T1", eventKey: "2026arli", matchKey: "q5", alliance: "red", teamNumber: 1, status: "pending" })], entries).size).toBe(0);
    const check = rescoutChecks([rescoutRow(1, 40), rescoutRow(2, 30), rescoutRow(3, 30)], entries).get("2026arli::q5::red")!;
    expect(check.entryIds).not.toContain("blue");
    expect(check.entryIds).not.toContain("other-match");
  });

  it("does not run the check when the re-scout is below the live accuracy: the alliance stays open, nobody is flagged", () => {
    const check = rescoutChecks([rescoutRow(1, 10), rescoutRow(2, 10), rescoutRow(3, 10)], entries).get("2026arli::q5::red")!;
    expect(check.verdict).toMatchObject({ status: "unconfirmed", accurate: false });
    expect(withRescoutFlags(entries, new Map([[check.key, check]]), new Set()).every((e) => e.autoFlags.length === 0)).toBe(true);
  });
});

describe("withRescoutFlags", () => {
  const failed = rescoutChecks([rescoutRow(1, 20), rescoutRow(2, 30), rescoutRow(3, 50)], entries);

  it("adds the derived flag to every live entry of a failed alliance, with the scout's share, and changes nothing else", () => {
    const flagged = withRescoutFlags(entries, failed, new Set());
    const e1 = flagged.find((e) => e.id === "e1")!;
    expect(e1.autoFlags).toHaveLength(1);
    expect(e1.autoFlags[0]).toMatchObject({ ruleId: RESCOUT_FLAG_ID, dismissed: false });
    expect(e1.autoFlags[0].detail).toContain("Robot 1");
    expect(e1.excluded).toBe(false);
    expect(isRescoutExcluded(e1)).toBe(true);
    expect(flagged.find((e) => e.id === "blue")!.autoFlags).toEqual([]);
    expect(flagged.find((e) => e.id === "other-match")!.autoFlags).toEqual([]);
  });

  it("an admin's dismissal lifts the exclusion (the flag stays visible as dismissed)", () => {
    const flagged = withRescoutFlags(entries, failed, new Set(["e1"]));
    const e1 = flagged.find((e) => e.id === "e1")!;
    expect(e1.autoFlags[0].dismissed).toBe(true);
    expect(isRescoutExcluded(e1)).toBe(false);
    expect(isRescoutExcluded(flagged.find((e) => e.id === "e2")!)).toBe(true);
  });

  it("flags nothing for a passed alliance and returns the same list", () => {
    const passed = rescoutChecks([rescoutRow(1, 40), rescoutRow(2, 30), rescoutRow(3, 30)], entries);
    expect(withRescoutFlags(entries, passed, new Set())).toBe(entries);
  });

  it("T-201: flagFailedRescouts derives the same flags from the re-scouts and the flag states, and leaves the list alone without re-scouts", () => {
    const rows = [rescoutRow(1, 20), rescoutRow(2, 30), rescoutRow(3, 50)];
    const flagged = flagFailedRescouts(entries, rows, undefined, (id) => id === "e1");
    expect(isRescoutExcluded(flagged.find((e) => e.id === "e1")!)).toBe(false);
    expect(isRescoutExcluded(flagged.find((e) => e.id === "e2")!)).toBe(true);
    expect(flagFailedRescouts(entries, [], undefined, () => false)).toBe(entries);
  });

  it("keeps the flags an entry already has", () => {
    const withOwn = entries.map((e) => (e.id === "e1" ? { ...e, autoFlags: [{ ruleId: "zero-main-scoring", dismissed: false }] } : e));
    const flagged = withRescoutFlags(withOwn, failed, new Set());
    expect(flagged.find((e) => e.id === "e1")!.autoFlags.map((f) => f.ruleId)).toEqual(["zero-main-scoring", RESCOUT_FLAG_ID]);
  });
});

describe("scoutRescoutMarks", () => {
  it("verifies every live scout of a passed alliance (Q6 a)", () => {
    const marks = scoutRescoutMarks(rescoutChecks([rescoutRow(1, 40), rescoutRow(2, 30), rescoutRow(3, 30)], entries));
    expect([...marks.keys()].sort()).toEqual(["u1", "u2", "u3"]);
    expect(marks.get("u1")).toMatchObject({ verified: 1, flagged: [] });
  });

  it("flags every live scout of a failed alliance, with the suspicion share of the robots that were compared", () => {
    const marks = scoutRescoutMarks(rescoutChecks([rescoutRow(1, 20), rescoutRow(2, 30), rescoutRow(3, 50)], entries));
    expect(marks.get("u1")!.flagged[0]).toMatchObject({ matchKey: "q5", alliance: "red", required: 95 });
    expect(marks.get("u1")!.verified).toBe(0);
    const shares = ["u1", "u2", "u3"].map((u) => marks.get(u)!.flagged[0].suspicion ?? 0);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
    expect(marks.get("u2")!.flagged[0].suspicion).toBe(0);
  });
});

describe("verifiedEntryIds (T-368)", () => {
  const check = (key: string, status: string, entryIds: string[], sessionId: string | null = null) => [key, { key, verdict: { status }, entryIds, sessionId } as unknown as AllianceCheck] as const;

  it("lists the real-event entries of passed checks only", () => {
    const checks = new Map([check("a", "passed", ["e1", "e2"]), check("b", "failed", ["e3"]), check("c", "passed", ["p1"], "session-1")]);
    expect([...verifiedEntryIds(checks)]).toEqual(["e1", "e2"]);
    expect(verifiedEntryIds(undefined).size).toBe(0);
  });

  it("the check shows only for a verified accuracy of 75% or more", () => {
    expect(showsVerifiedCheck(75, true)).toBe(true);
    expect(showsVerifiedCheck(74.4, true)).toBe(false);
    expect(showsVerifiedCheck(90, false)).toBe(false);
    expect(showsVerifiedCheck(null, true)).toBe(false);
  });
});

describe("liftVerifiedRescouts (T-321)", () => {
  const check = (status: string, entryIds: string[], accuracy: number | null, sessionId: string | null = null) =>
    ["k", { key: "k", verdict: { status }, entryIds, sessionId, group: { accuracy } } as unknown as AllianceCheck] as const;
  const low = [live("e1", 1, "u1", 40, {}, 60), live("e2", 2, "u2", 30, {}, 60), live("e3", 3, "u3", 30, {}, 60)];

  it("a passed check lifts its alliance to the re-scout's accuracy, never lowers it", () => {
    const out = liftVerifiedRescouts(low, new Map([check("passed", ["e1", "e2"], 90)]));
    expect(out.map((e) => e.accuracy?.value)).toEqual([0.9, 0.9, 0.6]);
    const high = [live("e1", 1, "u1", 40, {}, 95)];
    expect(liftVerifiedRescouts(high, new Map([check("passed", ["e1"], 90)]))[0].accuracy?.value).toBe(0.95);
  });

  it("failed, pending and practice checks change nothing", () => {
    for (const c of [check("failed", ["e1"], 90), check("pending", ["e1"], 90), check("passed", ["e1"], 90, "session-1"), check("passed", ["e1"], null)]) {
      expect(liftVerifiedRescouts(low, new Map([c]))[0].accuracy?.value).toBe(0.6);
    }
  });

  it("applyRescoutChecks returns the entries unchanged with no re-scouts", () => {
    expect(applyRescoutChecks(low, [], 3, () => false)).toBe(low);
  });
});
