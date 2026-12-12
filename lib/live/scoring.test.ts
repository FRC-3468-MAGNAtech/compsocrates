import { describe, expect, it } from "vitest";
import type { EventMatch } from "@/lib/events/types";
import type { ScoutEntry } from "@/lib/scout-entries";
import { resolveLiveAllianceScoring } from "./scoring";

function match(overrides: Partial<EventMatch> = {}): EventMatch {
  return {
    id: "m1",
    matchNumber: 1,
    type: "Qualification",
    description: null,
    series: null,
    played: true,
    redTeams: [100, 200],
    blueTeams: [300, 400],
    redScore: 100,
    blueScore: 50,
    redPenaltyPoints: 0,
    bluePenaltyPoints: 0,
    startTime: null,
    ...overrides,
  };
}

function entry(overrides: Partial<ScoutEntry> & { id: string; teamNumber: number; total: number }): ScoutEntry {
  return {
    teamId: "team1",
    uid: overrides.id,
    source: "live",
    mode: null,
    formId: "sample",
    formVersion: 1,
    scoutName: overrides.id,
    eventCode: "USWABON1",
    matchType: "Qualification",
    matchNumber: 1,
    values: {},
    score: { auto: 0, teleop: 0, endgame: 0, total: overrides.total },
    comments: "",
    submittedAt: "2026-01-01T00:00:00.000Z",
    excluded: false,
    autoFlags: [],
    manualFlags: [],
    accuracy: null,
    sessionId: null,
    libraryMatchId: null,
    ...overrides,
  };
}

describe("resolveLiveAllianceScoring", () => {
  it("returns null when the official score hasn't posted", () => {
    const m = match({ redScore: null });
    const entries: [ScoutEntry, ScoutEntry] = [
      entry({ id: "e1", teamNumber: 100, total: 50 }),
      entry({ id: "e2", teamNumber: 200, total: 50 }),
    ];
    expect(resolveLiveAllianceScoring(m, "red", entries)).toBeNull();
  });

  it("computes accuracy and writes it in both the 0-1 (entry) and 0-100 (session) scales", () => {
    const m = match();
    const entries: [ScoutEntry, ScoutEntry] = [
      entry({ id: "e1", teamNumber: 100, total: 50 }),
      entry({ id: "e2", teamNumber: 200, total: 50 }),
    ];
    const result = resolveLiveAllianceScoring(m, "red", entries);
    expect(result).not.toBeNull();
    expect(result!.sessionAccuracy).toBeCloseTo(100, 5);
    expect(result!.entryAccuracy.status).toBe("complete");
    expect(result!.entryAccuracy.value).toBeCloseTo(1, 5);
    expect(result!.sessionOfficialScore).toBe(100);
  });

  it("flags Zero Entries when both robots scored nothing", () => {
    const m = match({ redScore: 0 });
    const entries: [ScoutEntry, ScoutEntry] = [
      entry({ id: "e1", teamNumber: 100, total: 0 }),
      entry({ id: "e2", teamNumber: 200, total: 0 }),
    ];
    const result = resolveLiveAllianceScoring(m, "red", entries);
    expect(result!.sessionFlags.some((f) => f.type === "zero-entries")).toBe(true);
  });

  it("preserves a previously-dismissed auto-flag on re-resolution", () => {
    const m = match();
    const entries: [ScoutEntry, ScoutEntry] = [
      entry({ id: "e1", teamNumber: 100, total: 300, autoFlags: [{ ruleId: "unrealistic-teleop-scoring", dismissed: true }] }),
      entry({ id: "e2", teamNumber: 200, total: 50 }),
    ];
    const result = resolveLiveAllianceScoring(m, "red", entries);
    const e1Flags = result!.entryAutoFlags["e1"];
    const unrealistic = e1Flags.find((f) => f.ruleId === "unrealistic-teleop-scoring");
    expect(unrealistic?.dismissed).toBe(true);
  });
});

describe("resolveLiveAllianceScoring — 3-robot alliances", () => {
  const m = match({ redTeams: [100, 200, 300], blueTeams: [400, 500, 600], redScore: 90 });
  const three = [
    entry({ id: "e1", teamNumber: 100, total: 30 }),
    entry({ id: "e2", teamNumber: 200, total: 30 }),
    entry({ id: "e3", teamNumber: 300, total: 30 }),
  ];

  it("sums all three robots against the official score", () => {
    const result = resolveLiveAllianceScoring(m, "red", three);
    expect(result).not.toBeNull();
    expect(result!.sessionScoutedTotal).toBe(90);
    expect(result!.sessionAccuracy).toBeCloseTo(100, 5);
    expect(result!.entryAccuracy.status).toBe("complete");
    expect(Object.keys(result!.entryAutoFlags).sort()).toEqual(["e1", "e2", "e3"]);
  });

  it("is not complete (null) until every robot of the alliance has an entry", () => {
    expect(resolveLiveAllianceScoring(m, "red", three.slice(0, 2))).toBeNull();
  });

  it("flags Zero Entries only when all three scored nothing", () => {
    const zero = (id: string, teamNumber: number) => entry({ id, teamNumber, total: 0 });
    const allZero = resolveLiveAllianceScoring(m, "red", [zero("e1", 100), zero("e2", 200), zero("e3", 300)]);
    expect(allZero!.sessionFlags.map((f) => f.type)).toContain("zero-entries");
    const oneScored = resolveLiveAllianceScoring(m, "red", [zero("e1", 100), zero("e2", 200), entry({ id: "e3", teamNumber: 300, total: 5 })]);
    expect(oneScored!.sessionFlags.map((f) => f.type)).not.toContain("zero-entries");
  });
});

describe("T-361: live accuracy counts alliance objectives once when it has the form", () => {
  it("two role-less scouts who both recorded the same alliance objective are counted once", async () => {
    const { FTC_BUILTIN_FORMS } = await import("@/lib/ftc/games");
    const { calculateScore } = await import("@/lib/forms/scoring");
    const form = FTC_BUILTIN_FORMS.biobuzz;
    const values = { teleTipHive: 2 };
    const s = calculateScore(form, values);
    const e = (id: string, teamNumber: number, submittedAt: string) =>
      ({ id, teamId: "t", uid: id, source: "live", mode: null, formId: "biobuzz", formVersion: 1, scoutName: id, eventCode: "E", matchType: "Qualification", matchNumber: 1, teamNumber, values, score: { auto: s.auto, teleop: s.teleop, endgame: s.endgame, total: s.total }, comments: "", submittedAt, excluded: false, autoFlags: [], manualFlags: [], accuracy: null, sessionId: null, libraryMatchId: null }) as ScoutEntry;
    const m = match({ redTeams: [100, 200], blueTeams: [300, 400], redScore: s.total, blueScore: 0, redPenaltyPoints: 0, bluePenaltyPoints: 0 });
    const entries = [e("a", 100, "2026-12-12T10:00:00Z"), e("b", 200, "2026-12-12T10:01:00Z")];
    expect(resolveLiveAllianceScoring(m, "red", entries)!.sessionScoutedTotal).toBe(2 * s.total);
    const once = resolveLiveAllianceScoring(m, "red", entries, form)!;
    expect(once.sessionScoutedTotal).toBe(s.total);
    expect(once.sessionAccuracy).toBe(100);
  });
});
