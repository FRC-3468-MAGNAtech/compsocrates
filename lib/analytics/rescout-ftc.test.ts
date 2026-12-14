import { describe, expect, it } from "vitest";
import { FTC_GAME_DEFINITIONS } from "@/config/games/ftc";
import { PROGRAMS, isPathConnected, isUnavailableInProgram } from "@/config/programs";
import { ftcDocToScoutEntry } from "@/data/ftc/scouting";
import { highAccuracyMatches } from "@/lib/analytics/accuracy-verification";
import { analyticsEntry, rebuiltEntry } from "@/lib/analytics/cs-test-fixtures";
import { entryGameDoc } from "@/lib/analytics/rescout-docs";
import { ACCURACY_VERIFICATION_PATH } from "@/lib/analytics/rescout-flow";
import { rescoutChecks } from "@/lib/analytics/rescout-checks";
import { buildMatchComparison, compareEntries } from "@/lib/analytics/rescout-compare";
import { groupRescouts, toRescout } from "@/lib/analytics/rescouts";
import { getFtcGamePlugin } from "@/lib/ftc/games";
import { ftcProgramData } from "@/lib/ftc/program-data";
import { computeRescoutDiff } from "@/lib/games/common";
import type { ScoutEntry } from "@/lib/scout-entries";

// T-125: Accuracy Verification and Compare run for a program with 2-robot alliances and its own game (BIOBUZZ, flat values, no CS document).

const plugin = getFtcGamePlugin("BIOBUZZ");
const plugins = ftcProgramData.games.plugins;

/** A BIOBUZZ match entry (the stored shape, read through the FTC adapter). `values` is what the scout recorded. */
function ftcEntry(id: string, team: number, values: Record<string, unknown>, o: { practice?: boolean; match?: number; alliance?: "red" | "blue"; uid?: string; total?: number } = {}): ScoutEntry {
  const base = ftcDocToScoutEntry(id, {
    teamId: "team-a",
    uid: o.uid ?? "uid-1",
    scoutName: "Scout",
    source: o.practice ? "practice" : "event",
    mode: o.practice ? "trial" : null,
    sessionId: o.practice ? "S1" : null,
    libraryMatchId: null,
    eventCode: "2026-USTXAUS1",
    matchType: "Qualification",
    matchNumber: o.match ?? 5,
    teamNumber: team,
    formId: "biobuzz",
    formVersion: 1,
    values,
    score: { auto: 0, teleop: 0, endgame: 0, total: o.total ?? 0 },
    comments: "",
    submittedAt: "2026-01-10T15:00:00.000Z",
    excluded: false,
    autoFlags: [],
    manualFlags: [],
    accuracy: null,
  });
  return { ...base, alliance: o.alliance ?? (o.practice ? null : "red") };
}

describe("entryGameDoc", () => {
  it("finds the plugin and a flat document for a BIOBUZZ entry, which has no CS document", () => {
    const found = entryGameDoc(ftcEntry("a", 7000, { autoLeave: true, teleTipHive: 2 }), plugins);
    expect(found?.plugin.id).toBe("BIOBUZZ");
    expect(found?.doc).toMatchObject({ game: "BIOBUZZ", autoLeave: true, teleTipHive: 2 });
  });

  it("keeps using the CS adapter for the other program's games", () => {
    expect(entryGameDoc(rebuiltEntry("r", { team: "254" }))?.plugin.id).toBe("REBUILT");
  });

  it("is null for a form no game owns, and for a program game when its plugins are not given", () => {
    expect(entryGameDoc({ ...ftcEntry("a", 7000, {}), formId: "pit-scout" }, plugins)).toBeNull();
    expect(entryGameDoc(ftcEntry("a", 7000, {}))).toBeNull();
  });
});

describe("BIOBUZZ re-scout comparison", () => {
  it("is zero for identical scouting and grows with a different count or yes/no field", () => {
    const live = ftcEntry("live", 7000, { autoLeave: true, teleTipHive: 2, gardenPollenNectar: 4 });
    expect(compareEntries(live, ftcEntry("same", 7000, { autoLeave: true, teleTipHive: 2, gardenPollenNectar: 4 }, { practice: true }), plugins)?.diffPercent).toBe(0);
    const off = compareEntries(live, ftcEntry("off", 7000, { autoLeave: false, teleTipHive: 4, gardenPollenNectar: 4 }, { practice: true }), plugins);
    expect(off?.diffPercent).toBeGreaterThan(0);
    expect(off?.fields.find((f) => f.key === "autoLeave")?.diff).toBe(1);
    expect(off?.fields.find((f) => f.key === "teleTipHive")?.diff).toBe(1);
  });

  it("leaves an alliance objective out when the live scout never recorded it (the other scout's role)", () => {
    // the live entry is the Garden scout's: Tip Hive and Flower fields are stored absent, the re-scout recorded everything
    const live = ftcEntry("live", 7000, { autoLeave: true, gardenPollenNectar: 4 });
    const rescout = ftcEntry("re", 7000, { autoLeave: true, gardenPollenNectar: 4, autoTipHive: 2, teleTipHive: 3, flowerPollenNectar: 6 }, { practice: true });
    const diff = compareEntries(live, rescout, plugins);
    expect(diff?.diffPercent).toBe(0);
    expect(diff?.fields.map((f) => f.key)).not.toContain("teleTipHive");
    // a recorded zero is still a value the re-scout can contradict
    const zero = compareEntries(ftcEntry("z", 7000, { autoLeave: true, teleTipHive: 0 }), rescout, plugins);
    // 0 against 3 is 300%, capped at 100% per row (T-265)
    expect(zero?.fields.find((f) => f.key === "teleTipHive")?.diff).toBe(1);
  });

  it("scores both sides on the Accuracy Compare page", () => {
    const rescouts = [toRescout("r1", { eventKey: "2026-USTXAUS1", matchKey: "q5", alliance: "red", teamNumber: 7000, status: "submitted", practiceSessionId: "S1", scoutedScore: 20, officialScore: 40 })];
    const entries = [ftcEntry("live", 7000, { autoLeave: true, autoTipHive: 1 }, { total: 23 }), ftcEntry("re", 7000, { autoLeave: true, autoTipHive: 1 }, { practice: true, total: 23 })];
    const comparison = buildMatchComparison({ entries, rescouts, eventKey: "2026-USTXAUS1", matchKey: "q5", alliance: "red", plugins });
    expect(comparison.teams).toHaveLength(1);
    expect(comparison.teams[0].diff?.diffPercent).toBe(0);
    expect(comparison.teams[0].originalScore?.total).toBe(23);
    expect(comparison.teams[0].exemplarScore?.total).toBe(23);
  });
});

describe("BIOBUZZ verification config", () => {
  it("compares its own fields (counts within 1, yes/no fields exactly), not REBUILT's", () => {
    const keys = FTC_GAME_DEFINITIONS.BIOBUZZ.verification?.metrics.map((m) => m.key) ?? [];
    expect(keys).toEqual(expect.arrayContaining(["autoTipHive", "autoLeave", "diedDuringMatch"]));
    expect(keys).not.toContain("auto.estimatedFuel");
    const junior = { game: "BIOBUZZ", autoTipHive: 2, autoLeave: true };
    expect(plugin.verify(junior, { ...junior, autoTipHive: 3 }).mismatches).toEqual([]);
    expect(plugin.verify(junior, { ...junior, autoTipHive: 4 }).mismatches.map((m) => m.key)).toEqual(["autoTipHive"]);
    expect(plugin.verify(junior, { ...junior, autoLeave: false }).mismatches.map((m) => m.key)).toEqual(["autoLeave"]);
  });

  it("names only fields the game has", () => {
    const fieldKeys = new Set(FTC_GAME_DEFINITIONS.BIOBUZZ.fields.map((f) => f.key));
    for (const m of FTC_GAME_DEFINITIONS.BIOBUZZ.verification?.metrics ?? []) expect(fieldKeys.has(m.key), m.key).toBe(true);
    for (const f of FTC_GAME_DEFINITIONS.BIOBUZZ.rescoutFields) expect(fieldKeys.has(f.key), f.key).toBe(true);
  });
});

describe("computeRescoutDiff with skipWhenAbsent", () => {
  const specs = [
    { key: "a", label: "A", kind: "number", weight: 1 },
    { key: "b", label: "B", kind: "number", weight: 1, skipWhenAbsent: true },
  ] as const;

  it("drops the field from the difference and from the total weight when the original has no value", () => {
    expect(computeRescoutDiff({ a: 2 }, { a: 2, b: 9 }, specs)).toMatchObject({ diffPercent: 0, fields: [{ key: "a" }] });
    expect(computeRescoutDiff({ a: 2, b: 0 }, { a: 2, b: 9 }, specs).fields).toHaveLength(2);
    expect(computeRescoutDiff({ a: 2, b: null }, { a: 2, b: 9 }, specs).fields).toHaveLength(1);
  });

  it("compares a field with no flag even when the original lacks it (as before)", () => {
    expect(computeRescoutDiff({ b: 1 }, { a: 4, b: 1 }, specs).fields.map((f) => f.key)).toEqual(["a", "b"]);
  });
});

describe("alliance size", () => {
  const FTC_SIZE = PROGRAMS.ftc.event.allianceSize;

  it("is 2 for the program, so a two-robot alliance is complete and one robot is not", () => {
    expect(FTC_SIZE).toBe(2);
    const row = (team: number) => toRescout(`r${team}`, { eventKey: "2026-USTXAUS1", matchKey: "q5", alliance: "red", teamNumber: team, status: "submitted", practiceSessionId: "S1", scoutedScore: 20, officialScore: 40 });
    const one = [...groupRescouts([row(7000)], FTC_SIZE).values()][0];
    const two = [...groupRescouts([row(7000), row(7001)], FTC_SIZE).values()][0];
    expect(one.complete).toBe(false);
    expect(two.complete).toBe(true);
    expect(two.accuracy).toBe(100);
    // the default (the other program's size, 3) never completes a two-robot alliance
    expect([...groupRescouts([row(7000), row(7001)]).values()][0].complete).toBe(false);
  });

  it("offers a two-robot alliance as a high-accuracy match only with the program's size", () => {
    const entries = [analyticsEntry("a", { team: "7000", match: "q5", alliance: "red" }, 90), analyticsEntry("b", { team: "7001", match: "q5", alliance: "red" }, 90)];
    const noSchedule = new Map();
    expect(highAccuracyMatches(entries, noSchedule, (c) => c)).toHaveLength(0);
    expect(highAccuracyMatches(entries, noSchedule, (c) => c, FTC_SIZE)).toHaveLength(1);
  });

  it("judges a two-robot alliance's re-scout when given the size", () => {
    const entries = [
      ftcEntry("a", 7000, {}, { total: 20, uid: "u1" }),
      ftcEntry("b", 7001, {}, { total: 20, uid: "u2" }),
    ];
    const row = (team: number) => toRescout(`r${team}`, { eventKey: "2026-USTXAUS1", matchKey: "q5", alliance: "red", teamNumber: team, status: "submitted", practiceSessionId: "S1", scoutedScore: 20, officialScore: 40, originalAccuracy: 100 });
    // without the size (the other program's 3) the alliance never completes, so it stays pending
    expect([...rescoutChecks([row(7000), row(7001)], entries).values()][0].verdict.status).toBe("pending");
    const sized = [...rescoutChecks([row(7000), row(7001)], entries, FTC_SIZE).values()][0];
    expect(sized.group.complete).toBe(true);
    expect(sized.verdict.status).not.toBe("pending");
  });
});

describe("the pages and the re-scout flow are on for the program", () => {
  it("offers Accuracy Verification and Compare, and so the re-scout flow in Practice Scouting and the re-scout checks, with no lead log", () => {
    for (const path of ["/analytics/accuracy-verification", "/analytics/accuracy-compare"]) {
      expect(isUnavailableInProgram("ftc", path), path).toBe(false);
      expect(isPathConnected("ftc", path), path).toBe(true);
    }
    expect(isUnavailableInProgram("ftc", ACCURACY_VERIFICATION_PATH)).toBe(false);
    expect(PROGRAMS.ftc.verification.leadLogs).toBe(false);
    expect(PROGRAMS.frc.verification.leadLogs).toBe(true);
  });
});

describe("T-386: balls counted by hand weigh the same as the same balls in volleys", () => {
  const specs = FTC_GAME_DEFINITIONS.BIOBUZZ.rescoutFields.filter((f) => f.key === "teleVolleys" || f.key === "gardenPushes");
  it("2 counted by hand against one volley of 2 is a 0% difference", () => {
    expect(computeRescoutDiff({ teleVolleys: [], teleHiveBalls: 2 }, { teleVolleys: [2], teleHiveBalls: 0 }, specs).diffPercent).toBe(0);
    expect(computeRescoutDiff({ teleVolleys: [2] }, { teleVolleys: [], teleHiveBalls: 2 }, specs).diffPercent).toBe(0);
    expect(computeRescoutDiff({ gardenPushes: [4, 1] }, { gardenPushedBalls: 5 }, specs).diffPercent).toBe(0);
  });
  it("a real difference still counts", () => {
    expect(computeRescoutDiff({ teleVolleys: [4] }, { teleVolleys: [], teleHiveBalls: 2 }, specs).diffPercent).toBeGreaterThan(0);
  });
});
