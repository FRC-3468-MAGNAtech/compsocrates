import { describe, expect, it } from "vitest";
import type { AllianceCheck } from "@/lib/analytics/rescout-checks";
import type { ScoutEntry } from "@/lib/scout-entries";
import { canSeeGrades, estimateGrades, GRADE_CRITERIA, gradeMatchKey, type GradeInput } from "./grade-estimate";

const EVENT = "USEVENT1";
let n = 0;
function entry(overrides: Partial<ScoutEntry> & { uid: string; acc?: number | null }): ScoutEntry {
  const { acc, ...rest } = overrides;
  n += 1;
  return {
    id: `e${n}`,
    teamId: "team1",
    source: "event",
    mode: null,
    formId: "sample",
    formVersion: 1,
    scoutName: overrides.uid,
    eventCode: EVENT,
    matchType: "Qualification",
    matchNumber: n,
    teamNumber: 1,
    values: {},
    score: { auto: 0, teleop: 0, endgame: 0, total: 0 },
    comments: "",
    submittedAt: "2026-03-10T12:00:00.000Z",
    excluded: false,
    autoFlags: [],
    manualFlags: [],
    accuracy: acc === undefined || acc === null ? null : { status: "complete", value: acc, scoutedTotal: 0, penaltyPoints: 0, officialScore: 0 },
    sessionId: null,
    libraryMatchId: null,
    ...rest,
  } as ScoutEntry;
}

function check(scoutId: string, status: "passed" | "failed", similarity: number, eventKey = EVENT): AllianceCheck {
  return {
    key: `${eventKey}::Q${n}::red`,
    group: { eventKey } as AllianceCheck["group"],
    verdict: { status, robots: [{ teamNumber: 1, score: 10, scoutId, scoutName: scoutId, rescoutScore: 10, similarity }] } as unknown as AllianceCheck["verdict"],
    entryIds: [],
    scoutIds: [scoutId],
    sessionId: null,
    mode: null,
  };
}

function input(overrides: Partial<GradeInput>): GradeInput {
  return { eventCode: EVENT, scouts: [], entries: [], sessions: [], ...overrides };
}

const robot = (similarity: number) => ({ matchLabel: "Q1", teamNumber: 1, similarity });
const byId = (g: ReturnType<typeof estimateGrades>[number], id: string) => g.criteria.find((c) => c.id === id)!;

describe("estimateGrades (T-377)", () => {
  it("the criteria add up to 100", () => {
    expect(GRADE_CRITERIA.reduce((s, c) => s + c.points, 0)).toBe(100);
  });

  it("gives 100 to a scout who meets every pass mark", () => {
    const entries = [entry({ uid: "a", acc: 0.9 }), entry({ uid: "a", acc: 0.8 }), entry({ uid: "a", acc: 0.85, eventCode: "EARLIER", submittedAt: "2026-02-01T00:00:00.000Z" })];
    const checks = new Map([["k1", check("a", "passed", 90)]]);
    const [g] = estimateGrades(input({ scouts: [{ uid: "a", name: "A" }], entries, checks, exemplar: new Map([["a", [robot(90)]]]) }));
    expect(g.grade).toBe(100);
    expect(g.criteria.every((c) => c.state === "full")).toBe(true);
    expect(byId(g, "growth").reason).toContain("at EARLIER");
  });

  it("counts missing data as full points and says so", () => {
    const [g] = estimateGrades(input({ scouts: [{ uid: "a", name: "A" }], entries: [entry({ uid: "a", acc: null })] }));
    expect(g.grade).toBe(100);
    expect(byId(g, "rescout").state).toBe("no-data");
    expect(byId(g, "rescout").reason).toContain("Not counted against");
  });

  it("never takes a criterion below half its points", () => {
    const entries = [entry({ uid: "a", acc: 0.1 }), entry({ uid: "a", acc: 0.2 }), entry({ uid: "a", acc: 0.9, eventCode: "EARLIER", submittedAt: "2026-02-01T00:00:00.000Z" })];
    const checks = new Map([["k1", check("a", "failed", 10)]]);
    const [g] = estimateGrades(input({ scouts: [{ uid: "a", name: "A" }], entries, checks, exemplar: new Map([["a", [robot(10)]]]) }));
    for (const c of g.criteria.filter((c) => c.id !== "job")) {
      expect(c.state).toBe("partial");
      expect(c.points).toBe(c.max / 2);
    }
    expect(g.grade).toBe(63); // job 25 + half of the other 75
    expect(g.details).toMatchObject({ forms: 2, averageAccuracy: 15, highShare: 0 });
  });

  it("scales between the floor and the pass mark", () => {
    // 3 of 10 entries at 75%+ = 30%, against a 40% mark: 0.75 of 20 points
    const entries = Array.from({ length: 10 }, (_, i) => entry({ uid: "a", acc: i < 3 ? 0.8 : 0.5 }));
    const [g] = estimateGrades(input({ scouts: [{ uid: "a", name: "A" }], entries }));
    expect(byId(g, "high-accuracy").points).toBe(15);
  });

  it("works the Real Event figure out from the entries (the Adjusted figure)", () => {
    const entries = [entry({ uid: "a", acc: 0.3 }), entry({ uid: "a", acc: 0.3 })];
    const [g] = estimateGrades(input({ scouts: [{ uid: "a", name: "A" }], entries }));
    const re = byId(g, "real-event");
    expect(re.reason).toContain("Adjusted Real Event accuracy 30%");
    expect(re.points).toBe(7.5);
  });

  it("leaves picked matches out of the accuracy criteria but still counts them as forms", () => {
    const entries = [entry({ uid: "a", acc: 0.1, matchNumber: 1 }), entry({ uid: "a", acc: 0.9, matchNumber: 2 })];
    const checks = new Map([["k1", { ...check("a", "failed", 10), entryIds: [entries[0].id] }]]);
    const [g] = estimateGrades(input({ scouts: [{ uid: "a", name: "A" }], entries, checks, leftOut: new Set([gradeMatchKey(entries[0])]) }));
    expect(byId(g, "job").reason).toContain("2 forms");
    expect(byId(g, "high-accuracy").reason).toContain("1 of 1 scored entries");
    expect(byId(g, "real-event").reason).toContain("90%");
    expect(byId(g, "rescout").state).toBe("no-data");
    expect(g.details!.entries.map((e) => [e.leftOut, e.counted])).toEqual([
      [true, false],
      [false, true],
    ]);
    expect(g.grade).toBe(100);
  });

  it("judges the job against the team's median forms", () => {
    const entries = [...Array.from({ length: 10 }, () => entry({ uid: "b" })), ...Array.from({ length: 10 }, () => entry({ uid: "c" })), ...Array.from({ length: 4 }, () => entry({ uid: "a" }))];
    const grades = estimateGrades(input({ scouts: [{ uid: "a", name: "A" }, { uid: "b", name: "B" }], entries }));
    const a = grades.find((g) => g.uid === "a")!;
    expect(byId(a, "job").points).toBe(20); // 4 of a 5-form mark (half the median of 10)
    expect(grades.find((g) => g.uid === "b")!.grade).toBe(100);
  });

  it("does not grade a scout with no forms at the event, and lists them last", () => {
    const grades = estimateGrades(input({ scouts: [{ uid: "z", name: "Z" }, { uid: "a", name: "A" }], entries: [entry({ uid: "a" }), entry({ uid: "z", eventCode: "OTHER" })] }));
    expect(grades.map((g) => [g.uid, g.grade])).toEqual([
      ["a", 100],
      ["z", null],
    ]);
  });

  it("compares growth with practice before the event when there is no earlier event", () => {
    const sessions = [
      { uid: "a", kind: "solo" as const, status: "completed" as const, excluded: false, accuracy: 90, finishedAt: "2026-03-01T00:00:00.000Z" },
      { uid: "a", kind: "solo" as const, status: "completed" as const, excluded: false, accuracy: 10, finishedAt: "2026-04-01T00:00:00.000Z" }, // after the event: ignored
    ];
    const [g] = estimateGrades(input({ scouts: [{ uid: "a", name: "A" }], entries: [entry({ uid: "a", acc: 0.6 })], sessions }));
    const growth = byId(g, "growth");
    expect(growth.reason).toContain("1 practice session before the event");
    expect(growth.points).toBe(7.1); // 60 against a mark of 85: 10 x 0.706
  });

  it("uses only this event's re-scout checks, and explains an unconfirmed one", () => {
    const checks = new Map([
      ["k1", check("a", "failed", 20, "OTHER")],
      ["k2", check("a", "passed", 80)],
    ]);
    const [g] = estimateGrades(input({ scouts: [{ uid: "a", name: "A" }], entries: [entry({ uid: "a", acc: 0.9 })], checks }));
    expect(byId(g, "rescout").reason).toContain("Accuracy Verification: 1 passed, 0 failed.");
    expect(g.details!.checks).toHaveLength(1);
    expect(g.details!.checks[0]).toMatchObject({ status: "passed", robots: [{ teamNumber: 1, mine: true, score: 10, rescoutScore: 10, similarity: 80 }] });
    const unconfirmed = new Map([["k3", check("a", "unconfirmed" as "passed", 0)]]);
    const [h] = estimateGrades(input({ scouts: [{ uid: "a", name: "A" }], entries: [entry({ uid: "a", acc: 0.9 })], checks: unconfirmed }));
    expect(byId(h, "rescout").reason).toContain("1 not confirmed (the robot scores could not be compared)");
    expect(h.details!.verification).toEqual({ passed: 0, failed: 0, lessAccurate: 0, notCompared: 1 });
  });

  it("takes the exemplar from Accuracy Compare's differences", () => {
    const [g] = estimateGrades(input({ scouts: [{ uid: "a", name: "A" }], entries: [entry({ uid: "a", acc: 0.9 })], exemplar: new Map([["a", [robot(77.7)]]]) }));
    const ex = byId(g, "rescout");
    expect(ex.reason).toContain("22.3% different");
    expect(ex.state).toBe("full");
    expect(g.details!.rescouts).toEqual([{ matchLabel: "Q1", teamNumber: 1, similarity: 77.7, differencePercent: 22.3 }]);
  });
});

describe("canSeeGrades", () => {
  it("admins and Team Coaches only, not Team Mentors", () => {
    expect(canSeeGrades({ isAdmin: true, primaryRole: "scout" as never, secondaryRoles: [] })).toBe(true);
    expect(canSeeGrades({ isAdmin: false, primaryRole: "scout" as never, secondaryRoles: ["team-coach"] })).toBe(true);
    expect(canSeeGrades({ isAdmin: false, primaryRole: "team-mentor", secondaryRoles: [] })).toBe(false);
    expect(canSeeGrades(null)).toBe(false);
  });
});
