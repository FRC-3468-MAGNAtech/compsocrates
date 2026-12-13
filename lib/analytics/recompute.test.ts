import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EventMatch } from "@/lib/events/types";
import type { ScoutEntry } from "@/lib/scout-entries";
import { canRecalculateAccuracy, recomputeQuietly, shouldRecomputeAfterSave } from "./recompute-policy";

// Post-save accuracy. A scout's save never shows an error because of the recompute; in a program whose entries only an admin may update, only an admin writes
// the derived fields; the Recalculate button is admin-only there; the recompute reads and writes the program it is in. Mocked: no network.

const mocks = vi.hoisted(() => ({
  getMatchesForEvent: vi.fn(),
  getEventEntries: vi.fn(),
  updateEntry: vi.fn(async (...args: unknown[]) => void args),
  getHandScores: vi.fn(async (): Promise<unknown[]> => []),
}));
vi.mock("@/lib/official-scores", () => ({ getHandScores: mocks.getHandScores }));

vi.mock("@/lib/events/actions", () => ({ getMatchesForEvent: mocks.getMatchesForEvent }));
vi.mock("@/lib/scout-entries", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/scout-entries")>()),
  getEventEntries: mocks.getEventEntries,
  updateEntry: mocks.updateEntry,
}));
// The built-in form resolver is not under test: every entry resolves to a scored form.
const form = { id: "biobuzz", version: 1, scoringEnabled: true, sections: [] };
vi.mock("@/lib/forms/resolver", () => ({ builtinFormResolver: () => form }));

import { computeEventRescorePlan, recalculateMatch, recomputeAfterSave, recomputeForEvent } from "./recompute";
import type { HandScore } from "./official-scores";

const entry = (id: string, teamNumber: number, total: number): ScoutEntry =>
  ({
    id, teamId: "t1", uid: "u", source: "event", mode: null, formId: "biobuzz", formVersion: 1, scoutName: "S", eventCode: "EVT", matchType: "Qualification", matchNumber: 1, teamNumber,
    values: {}, score: { auto: 0, teleop: total, endgame: 0, total }, comments: "", submittedAt: "2026-01-01T00:00:00.000Z", excluded: false, autoFlags: [], manualFlags: [], accuracy: null, sessionId: null, libraryMatchId: null,
  }) as ScoutEntry;

const match = { type: "Qualification", matchNumber: 1, redTeams: [100, 200], blueTeams: [300, 400], redScore: 50, blueScore: 10, redPenaltyPoints: 0, bluePenaltyPoints: 0 } as unknown as EventMatch;

// When a test calls `useStore`, entries live in this list: reads return copies and writes land in it (so a second pass reads what the first wrote).
let stored: ScoutEntry[] | null = null;
function useStore(entries: ScoutEntry[]) {
  stored = entries.map((e) => ({ ...e }));
  mocks.getEventEntries.mockImplementation(async () => stored!.map((e) => ({ ...e })));
  mocks.updateEntry.mockImplementation(async (...args: unknown[]) => {
    const [id, patch] = args as [string, Partial<ScoutEntry>];
    stored = stored!.map((e) => (e.id === id ? { ...e, ...patch } : e));
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.updateEntry.mockReset();
  mocks.updateEntry.mockResolvedValue(undefined);
  useStore([entry("e1", 100, 30), entry("e2", 200, 20)]);
  mocks.getMatchesForEvent.mockImplementation(async (_code: string, type: string) => ({ ok: true, data: type === "Qualification" ? [match] : [] }));
  mocks.getHandScores.mockReset();
  mocks.getHandScores.mockResolvedValue([]);
});

describe("who recomputes", () => {
  it("the default program: everyone, as before", () => {
    expect(shouldRecomputeAfterSave({ ownEntryStore: false, isAdmin: false })).toBe(true);
    expect(canRecalculateAccuracy({ ownEntryStore: false, isAdmin: false })).toBe(true);
  });
  it("a program with its own entry store: admins only, for the save and for the button", () => {
    expect(shouldRecomputeAfterSave({ ownEntryStore: true, isAdmin: false })).toBe(false);
    expect(shouldRecomputeAfterSave({ ownEntryStore: true, isAdmin: true })).toBe(true);
    expect(canRecalculateAccuracy({ ownEntryStore: true, isAdmin: false })).toBe(false);
    expect(canRecalculateAccuracy({ ownEntryStore: true, isAdmin: true })).toBe(true);
  });
});

describe("a scout saves an entry in FTC", () => {
  const args = { teamId: "t1", eventCode: "EVT", season: 2025, resolveForm: (() => form) as never, program: "ftc" as const, ownEntryStore: true };

  it("a plain scout's save triggers no read and no write, so nothing can be denied", async () => {
    recomputeAfterSave({ ...args, isAdmin: false });
    await Promise.resolve();
    expect(mocks.getEventEntries).not.toHaveBeenCalled();
    expect(mocks.getMatchesForEvent).not.toHaveBeenCalled();
    expect(mocks.updateEntry).not.toHaveBeenCalled();
  });

  it("an admin's save recomputes the event in the FTC program", async () => {
    recomputeAfterSave({ ...args, isAdmin: true });
    await vi.waitFor(() => expect(mocks.updateEntry).toHaveBeenCalledTimes(2));
    expect(mocks.getEventEntries).toHaveBeenCalledWith("t1", "EVT", "ftc");
    expect(mocks.getMatchesForEvent).toHaveBeenCalledWith("EVT", "Qualification", 2025, "ftc");
    expect(mocks.updateEntry).toHaveBeenCalledWith("e1", expect.objectContaining({ accuracy: expect.objectContaining({ status: "complete", value: 1 }) }), {}, "ftc");
  });

  it("a denied write after an admin save is swallowed (never thrown), reported quietly", async () => {
    vi.useFakeTimers(); // the retries wait 2s and 8s: do not leave timers behind
    mocks.updateEntry.mockRejectedValue(Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => recomputeAfterSave({ ...args, isAdmin: true })).not.toThrow();
    await vi.advanceTimersByTimeAsync(20000);
    expect(warn).toHaveBeenCalledTimes(3); // the first try and two retries, each reported quietly
    expect(mocks.updateEntry).toHaveBeenCalledTimes(6); // two entries, three tries
    warn.mockRestore();
    vi.useRealTimers();
  });
});

describe("the default program is unchanged", () => {
  it("every save recomputes, with the default program's reads", async () => {
    recomputeAfterSave({ teamId: "t1", eventCode: "EVT", season: 2026, resolveForm: (() => form) as never, program: "frc", ownEntryStore: false, isAdmin: false });
    await vi.waitFor(() => expect(mocks.updateEntry).toHaveBeenCalledTimes(2));
    expect(mocks.getEventEntries).toHaveBeenCalledWith("t1", "EVT", "frc");
    expect(mocks.updateEntry).toHaveBeenCalledWith("e1", expect.anything(), {}, "frc");
  });
});

describe("Recalculate Accuracy", () => {
  it("computes accuracy from the role-split entries (absent role fields are 0 in each robot's total) and writes it for both", async () => {
    const plan = await computeEventRescorePlan("t1", "EVT", 2025, (() => form) as never, "ftc");
    expect(plan.map((p) => p.after.status)).toEqual(["complete", "complete"]);
    expect(plan[0].after.value).toBe(1); // 30 + 20 = the official 50
  });

  it("an admin's recalculation that is denied throws, so the button can say so", async () => {
    mocks.updateEntry.mockRejectedValue(new Error("denied"));
    await expect(recomputeForEvent("t1", "EVT", 2025, (() => form) as never, "ftc")).rejects.toThrow("denied");
  });
});

describe("recomputeQuietly", () => {
  const instant = { wait: async () => {}, onFailure: () => {} };

  it("resolves true when the run succeeds, false after the retries are used up, and never throws", async () => {
    const ok = vi.fn(async () => {});
    expect(await recomputeQuietly(ok, instant)).toBe(true);
    const bad = vi.fn(async () => {
      throw new Error("nope");
    });
    expect(await recomputeQuietly(bad, instant)).toBe(false);
    expect(bad).toHaveBeenCalledTimes(3); // the first try and two retries
  });

  it("retries until a later attempt works", async () => {
    let n = 0;
    const flaky = vi.fn(async () => {
      if (++n < 2) throw new Error("later");
    });
    expect(await recomputeQuietly(flaky, instant)).toBe(true);
    expect(flaky).toHaveBeenCalledTimes(2);
  });

  it("a reporter that throws cannot break the save", async () => {
    const onFailure = () => {
      throw new Error("reporter");
    };
    expect(await recomputeQuietly(async () => { throw new Error("x"); }, { wait: async () => {}, onFailure, retries: 1 })).toBe(false);
  });
});

describe("hand-entered official scores (T-339 / T-341 to T-344)", () => {
  const hand = (over: Partial<HandScore> = {}): HandScore => ({
    matchType: "Qualification", matchNumber: 1, redTeams: [100, 200], blueTeams: [300, 400], redScore: 50, blueScore: 10, redPenaltyPoints: null, bluePenaltyPoints: null, excluded: false, enteredBy: "admin", enteredAt: "2026-12-12T00:00:00.000Z", ...over,
  });
  const noApiScore = () => mocks.getMatchesForEvent.mockImplementation(async () => ({ ok: false, error: "unreachable" }));
  const args = ["t1", "EVT", 2025, (() => form) as never, "frc"] as const;

  it("a match the API cannot give gets accuracy from the hand-entered score, exactly as from an API score", async () => {
    const fromApi = await computeEventRescorePlan(...args);
    noApiScore();
    mocks.getHandScores.mockResolvedValue([hand()]);
    const fromHand = await computeEventRescorePlan(...args);
    expect(fromHand.map((p) => p.after)).toEqual(fromApi.map((p) => p.after));
    expect(fromHand[0].after.status).toBe("complete");
    expect(mocks.getHandScores).toHaveBeenCalledWith("t1", "EVT", "frc");
  });

  it("the API's score wins over a hand-entered one", async () => {
    mocks.getHandScores.mockResolvedValue([hand({ redScore: 999 })]);
    const plan = await computeEventRescorePlan(...args);
    expect(plan[0].after.officialScore).toBe(50);
  });

  it("an excluded score is not used, and a failed read of the scores changes nothing", async () => {
    noApiScore();
    mocks.getHandScores.mockResolvedValue([hand({ excluded: true })]);
    expect((await computeEventRescorePlan(...args))[0].after.value).toBeNull();
    mocks.getHandScores.mockRejectedValue(new Error("permission-denied"));
    expect((await computeEventRescorePlan(...args))[0].after.value).toBeNull();
  });

  it("scores the caller passes are used without another read", async () => {
    noApiScore();
    await computeEventRescorePlan(...args, [hand()]);
    expect(mocks.getHandScores).not.toHaveBeenCalled();
  });

  it("recalculateMatch writes only that match's changed entries, including a cleared accuracy on a program that otherwise keeps it", async () => {
    noApiScore();
    mocks.getEventEntries.mockResolvedValue([
      { ...entry("e1", 100, 30), accuracy: { status: "complete", value: 0.9, scoutedTotal: 50, penaltyPoints: 0, officialScore: 50 } },
      { ...entry("e2", 200, 20), accuracy: { status: "complete", value: 0.9, scoutedTotal: 50, penaltyPoints: 0, officialScore: 50 } },
      { ...entry("e3", 100, 5), matchNumber: 2 },
    ]);
    const result = await recalculateMatch({ teamId: "t1", eventCode: "EVT", season: 2025, matchType: "Qualification", matchNumber: 1, resolveForm: (() => form) as never, program: "ftc", handScores: [] });
    expect(result).toEqual({ written: 2, entries: 2 });
    const written = mocks.updateEntry.mock.calls.map((c) => (c as unknown[])[0]);
    expect(written).toEqual(["e1", "e2"]);
  });
});

describe("T-356: the automatic recompute never overwrites accuracy when the official scores could not be read", () => {
  const scored = (id: string, teamNumber: number, total: number): ScoutEntry => ({
    ...entry(id, teamNumber, total),
    accuracy: { status: "complete", value: 0.9, scoutedTotal: 45, penaltyPoints: 0, officialScore: 50 },
  });
  beforeEach(() => useStore([scored("e1", 100, 30), scored("e2", 200, 20)]));

  it("a failed match read leaves every recorded accuracy as it was (no write)", async () => {
    mocks.getMatchesForEvent.mockImplementation(async () => ({ ok: false, error: "rate limited" }));
    await recomputeForEvent("t1", "EVT", 2025, (() => form) as never, "frc");
    expect(mocks.updateEntry).not.toHaveBeenCalled();
  });

  it("a failed read of the hand-entered scores leaves a hand-scored match as it was", async () => {
    mocks.getMatchesForEvent.mockImplementation(async () => ({ ok: true, data: [] }));
    mocks.getHandScores.mockRejectedValue(new Error("unavailable"));
    await recomputeForEvent("t1", "EVT", 2025, (() => form) as never, "frc");
    expect(mocks.updateEntry).not.toHaveBeenCalled();
  });

  it("when the reads succeed, a match with no score yet is still written (awaiting results)", async () => {
    mocks.getMatchesForEvent.mockImplementation(async (_c: string, type: string) => ({ ok: true, data: type === "Qualification" ? [{ ...match, redScore: null, blueScore: null }] : [] }));
    await recomputeForEvent("t1", "EVT", 2025, (() => form) as never, "frc");
    expect(mocks.updateEntry).toHaveBeenCalledTimes(2);
    expect(mocks.updateEntry).toHaveBeenCalledWith("e1", expect.objectContaining({ accuracy: expect.objectContaining({ status: "awaiting-results" }) }), {}, "frc");
  });

  it("a failed read of one level only protects that level's entries", async () => {
    useStore([scored("e1", 100, 30), scored("e2", 200, 20), { ...scored("p1", 100, 30), matchType: "Playoff" }]);
    mocks.getMatchesForEvent.mockImplementation(async (_c: string, type: string) => (type === "Playoff" ? { ok: false, error: "down" } : { ok: true, data: [match] }));
    await recomputeForEvent("t1", "EVT", 2025, (() => form) as never, "frc");
    expect(mocks.updateEntry.mock.calls.map((c) => (c as unknown[])[0])).toEqual(["e1", "e2"]);
  });
});

describe("T-356: concurrent recomputes settle on the newest entries", () => {
  it("writes only what changed, and stops once a pass finds nothing to change", async () => {
    useStore([entry("e1", 100, 30), entry("e2", 200, 20)]);
    await recomputeForEvent("t1", "EVT", 2025, (() => form) as never, "frc");
    expect(mocks.updateEntry).toHaveBeenCalledTimes(2);
    expect(mocks.getEventEntries).toHaveBeenCalledTimes(2); // the second pass found nothing to write
    mocks.updateEntry.mockClear();
    await recomputeForEvent("t1", "EVT", 2025, (() => form) as never, "frc");
    expect(mocks.updateEntry).not.toHaveBeenCalled(); // nothing changed since
  });

  it("a recompute that wrote older numbers (one robot missing) corrects them on its next pass when the partner's entry is there", async () => {
    useStore([entry("e1", 100, 30)]);
    // the first read sees only e1 (as a browser that saved before its partner); by the next read the partner's entry exists
    let reads = 0;
    mocks.getEventEntries.mockImplementation(async () => {
      reads += 1;
      if (reads === 2) stored = [...stored!, entry("e2", 200, 20)];
      return stored!.map((e) => ({ ...e }));
    });
    await recomputeForEvent("t1", "EVT", 2025, (() => form) as never, "frc");
    expect(stored!.map((e) => e.accuracy?.status)).toEqual(["complete", "complete"]);
    expect(stored![0].accuracy?.value).toBe(1);
  });

  it("never runs more than the pass limit", async () => {
    mocks.getEventEntries.mockResolvedValue([entry("e1", 100, 30), entry("e2", 200, 20)]); // writes never land, so every pass sees a change
    await recomputeForEvent("t1", "EVT", 2025, (() => form) as never, "frc");
    expect(mocks.getEventEntries).toHaveBeenCalledTimes(3);
  });
});
