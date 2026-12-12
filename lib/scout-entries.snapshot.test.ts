// T-240 (b), the team's scouting entries in the browser: `useTeamScoutEntries` keeps its output when the `entries` snapshot serves it (the default program's legacy rows and
// flag states included), starts NO listener on the team's whole entry collection on that path, lays this device's own saves, edits and deletes over it at once, falls back to
// the direct read on any failure but the quota, and never uses another team's rows. The default program runs on the fake Firestore; a program with its own entry store
// (the port) is checked through its port.
import { beforeEach, describe, expect, it, vi } from "vitest";

const ctl = vi.hoisted(() => ({
  config: { snapshots: { entries: true } } as Record<string, unknown> | null,
  api: [] as string[],
  handler: (() => ({})) as (path: string) => unknown,
  program: "frc",
  data: null as null | Record<string, unknown>,
}));

vi.mock("react", async () => (await import("@/test-stubs/hook-runtime")).hookMock(await vi.importActual<typeof import("react")>("react")));
vi.mock("firebase/firestore", async () => (await import("@/test-stubs/fake-firestore")).fakeFirestoreModule);
vi.mock("@/lib/firebase/client", () => ({ db: { fake: true }, auth: { currentUser: { uid: "u1" } }, isFirebaseConfigured: () => true }));
vi.mock("@/lib/program/data", () => ({ useProgramData: () => ctl.data, programData: () => ctl.data }));
vi.mock("@/lib/program/context", () => ({ useProgram: () => ctl.program, useProgramConfig: () => ({ connection: { features: { live: true, practice: true } } }) }));
vi.mock("@/lib/team-roster", async (orig) => ({ ...(await orig<typeof import("@/lib/team-roster")>()), loadRosterExtras: async () => ({ members: [], denied: false }), useRosterExtras: () => [] }));
vi.mock("@/lib/auth", () => ({ useAuth: () => ({ profile: null, user: { uid: "u1" } }) }));
vi.mock("@/lib/personal/scope", () => ({ personalScopeUid: () => null }));
vi.mock("@/lib/memberships/client", () => ({ membershipsEnabled: async () => false, useMembershipsEnabled: () => false, membershipApi: {}, publicConfigOnce: async () => ctl.config }));
vi.mock("@/lib/api-client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api-client")>("@/lib/api-client");
  return {
    ApiError: actual.ApiError,
    authedApi: async (path: string) => {
      ctl.api.push(path);
      const out = ctl.handler(path);
      if (out instanceof Error) throw out;
      return out;
    },
  };
});

import * as fake from "@/test-stubs/fake-firestore";
import * as rt from "@/test-stubs/hook-runtime";
import { ApiError } from "@/lib/api-client";
import { rebuiltDoc } from "@/lib/analytics/cs-test-fixtures";
import { ftcDocsToScoutEntries } from "@/data/ftc/scouting";
import { resetSnapshotClientForTests } from "@/lib/snapshot/client";
import { noteEntryWrite, resetEntryOverlayForTests } from "@/lib/snapshot/entry-overlay";
import { deleteEntry, resetEntryTouchCopiesForTests, resetLegacyRowsMemoryForTests, saveEntry, useTeamScoutEntries, type ScoutEntry } from "@/lib/scout-entries";

const meta = (dataset: string, rows: unknown[], over: Record<string, unknown> = {}) => ({ ok: true, dataset, program: ctl.program, teamId: "T1", builtAt: Date.now(), buildId: "b1", chunk: 0, chunks: 1, stale: false, refreshWaitMs: null, rows, ...over });
const project = (e: ScoutEntry) => ({ id: e.id, uid: e.uid, scout: e.scoutName, team: e.teamNumber, match: e.matchNumber, total: e.score.total, flags: e.manualFlags.map((f) => f.reason), teamId: e.teamId });
const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => a.id.localeCompare(b.id));

let teamCounter = 0;
beforeEach(() => {
  ctl.config = { snapshots: { entries: true } };
  ctl.api = [];
  ctl.program = "frc";
  ctl.data = null;
  fake.resetFake();
  resetSnapshotClientForTests();
  resetEntryOverlayForTests();
  resetEntryTouchCopiesForTests();
  resetLegacyRowsMemoryForTests();
});

// ---- the default program, on the fake Firestore ----

const seeded = new Map<string, Record<string, unknown>>();
const put = (path: string, data: Record<string, unknown>) => {
  seeded.set(path, data);
  fake.seed(path, data);
};

/** One team: a member, stamped rows, a legacy row with an empty `teamId` (found by `scoutId`), another team's row, and a flag state. Returns the team id. */
function seedRoot(): string {
  teamCounter += 1;
  const team = `RT-${teamCounter}`;
  const row = (match: string, robot: string, over: Record<string, unknown>) => ({ ...rebuiltDoc({ match, team: robot, scout: "Scout 0", event: "2026arli", autoFuel: 4, teleFuel: 6 }), scoutId: "u0", ...over });
  put("users/u0", { teamId: team, displayName: "Scout 0", role: "match-scout" });
  put("scouting/a1", row("q1", "254", { teamId: team }));
  put("scouting/a2", row("q2", "971", { teamId: team }));
  put("scouting/old", row("q3", "118", { teamId: "" }));
  put("scouting/foreign", row("q4", "254", { teamId: "OTHER" }));
  put("scoutingFlagStates/scoutingEntry:a1", { teamId: team, entityType: "scoutingEntry", entityId: "a1", manualFlagged: true, manualReason: "odd" });
  return team;
}

const rootRows = (team: string) => {
  const raw = (id: string) => ({ id, data: seeded.get(`scouting/${id}`) as Record<string, unknown> });
  return { stamped: [raw("a1"), raw("a2")], legacy: [raw("old")], flags: [{ id: "scoutingEntry:a1", data: seeded.get("scoutingFlagStates/scoutingEntry:a1") as Record<string, unknown> }], team };
};

async function feed(team: string): Promise<{ entries: ScoutEntry[]; loaded: boolean }> {
  const h = rt.renderHook(() => useTeamScoutEntries(team));
  await rt.settle();
  const out = { entries: h.result.current.entries, loaded: h.result.current.loaded };
  h.unmount();
  return out;
}

describe("the default program, entries (and flags) snapshot ON", () => {
  it("delivers exactly what the direct read delivers, legacy row and flag state included, with no scouting listener and no member `in` queries", async () => {
    const team = seedRoot();
    ctl.config = { snapshots: {} };
    const direct = await feed(team);
    expect(direct.entries.map((e) => e.id).sort()).toEqual(["a1", "a2", "old"]);

    const rows = rootRows(team);
    resetSnapshotClientForTests();
    resetLegacyRowsMemoryForTests();
    ctl.config = { snapshots: { entries: true, flags: true } };
    ctl.handler = (path) => (path.includes("/entries?") ? meta("entries", [...rows.stamped, ...rows.legacy], { teamId: team }) : meta("flags", rows.flags, { teamId: team }));
    fake.resetBilling();
    const served = await feed(team);
    expect(served.loaded).toBe(true);
    expect(byId(served.entries).map(project)).toEqual(byId(direct.entries).map(project));
    expect(served.entries.find((e) => e.id === "a1")?.manualFlags.map((f) => f.reason)).toEqual(direct.entries.find((e) => e.id === "a1")?.manualFlags.map((f) => f.reason));
    expect(fake.billing.byCollection.scouting ?? 0).toBe(0);
    expect(fake.billing.byCollection.users ?? 0).toBe(0);
    expect(fake.billing.byCollection.scoutingFlagStates ?? 0).toBe(0);
    expect(ctl.api.map((p) => p.split("?")[0]).sort()).toEqual(["/api/snapshot/entries", "/api/snapshot/flags"]);
  });

  it("with only the entries switch on, flag states still come from their own listener", async () => {
    const team = seedRoot();
    const rows = rootRows(team);
    ctl.handler = () => meta("entries", [...rows.stamped, ...rows.legacy], { teamId: team });
    fake.resetBilling();
    const served = await feed(team);
    expect(served.entries.find((e) => e.id === "a1")?.manualFlags).toHaveLength(1);
    expect(fake.billing.byCollection.scouting ?? 0).toBe(0);
    expect(fake.billing.byCollection.scoutingFlagStates ?? 0).toBeGreaterThan(0);
  });

  it("an entry this device saves after the snapshot was built shows at once (one read of that document)", async () => {
    const team = seedRoot();
    const rows = rootRows(team);
    ctl.handler = () => meta("entries", rows.stamped, { teamId: team });
    const h = rt.renderHook(() => useTeamScoutEntries(team));
    await rt.settle();
    expect(h.result.current.entries.map((e) => e.id).sort()).toEqual(["a1", "a2"]);
    const fresh = rebuiltDoc({ match: "q9", team: "604", scout: "Scout 0", event: "2026arli", autoFuel: 1, teleFuel: 1 });
    put("scouting/new1", { ...fresh, teamId: team, scoutId: "u0" });
    noteEntryWrite("frc", "new1");
    await rt.settle();
    expect(h.result.current.entries.map((e) => e.id).sort()).toEqual(["a1", "a2", "new1"]);
    h.unmount();
  });

  it("an entry this device deletes disappears at once", async () => {
    const team = seedRoot();
    const rows = rootRows(team);
    ctl.handler = () => meta("entries", rows.stamped, { teamId: team });
    const h = rt.renderHook(() => useTeamScoutEntries(team));
    await rt.settle();
    noteEntryWrite("frc", "a2", { deleted: true }); // what deleteEntry notes after its delete (the fake Firestore has no deleteDoc; the port test runs deleteEntry itself)
    await rt.settle();
    expect(h.result.current.entries.map((e) => e.id)).toEqual(["a1"]);
    h.unmount();
  });

  it("any failure but the quota falls back to the direct read; the quota keeps the screen and reads nothing", async () => {
    const team = seedRoot();
    ctl.handler = () => new ApiError("boom", 500, "server_error", null);
    const fallback = await feed(team);
    expect(fallback.entries.map((e) => e.id).sort()).toEqual(["a1", "a2", "old"]);

    const team2 = seedRoot();
    resetSnapshotClientForTests();
    ctl.handler = () => new ApiError("over quota", 503, "quota_exceeded", null);
    fake.resetBilling();
    const quota = await feed(team2);
    expect(quota.loaded).toBe(true);
    expect(quota.entries).toEqual([]);
    expect(fake.billing.byCollection.scouting ?? 0).toBe(0);
  });

  it("rows for another team are never used: the direct read answers instead", async () => {
    const team = seedRoot();
    ctl.handler = () => meta("entries", [{ id: "x", data: { teamId: "T9" } }], { teamId: "T9" });
    const out = await feed(team);
    expect(out.entries.map((e) => e.id).sort()).toEqual(["a1", "a2", "old"]);
  });
});

describe("the entries snapshot switch OFF (or missing)", () => {
  it.each([[{ snapshots: { entries: false } }], [{}], [null]])("reads Firestore directly, exactly as before (%j)", async (config) => {
    const team = seedRoot();
    ctl.config = config as Record<string, unknown> | null;
    const out = await feed(team);
    expect(ctl.api).toEqual([]);
    expect(out.entries.map((e) => e.id).sort()).toEqual(["a1", "a2", "old"]);
  });
});

// ---- a program with its own entry store (the port) ----

describe("a program with a port, entries snapshot ON", () => {
  const ftcDoc = (id: string, over: Record<string, unknown> = {}) => ({ id, data: { teamId: "T1", uid: "u1", scoutName: "Fay", eventCode: "e1", matchType: "Qualification", matchNumber: 3, teamNumber: 111, source: "event", submittedAt: "2026-01-01T00:00:00.000Z", ...over } });
  const subscribeTeam = vi.fn();
  const getOne = vi.fn();
  const save = vi.fn();
  const remove = vi.fn();
  const port = (extra: Record<string, unknown> = {}) => {
    ctl.data = { scoutEntries: { subscribeTeam, getOne, save, delete: remove, update: vi.fn(), snapshotRows: ftcDocsToScoutEntries, ...extra } };
  };
  beforeEach(() => {
    ctl.program = "ftc";
    subscribeTeam.mockReset().mockImplementation((_t: string, onData: (e: ScoutEntry[]) => void) => {
      onData(ftcDocsToScoutEntries([ftcDoc("DIRECT-1")]));
      return () => undefined;
    });
    getOne.mockReset();
    save.mockReset().mockResolvedValue("NEW-1");
    remove.mockReset().mockResolvedValue(undefined);
    ctl.handler = () => meta("entries", [ftcDoc("E-1"), ftcDoc("E-2", { matchNumber: 4 })]);
    port();
  });

  it("serves the converter's own entries and never subscribes to the team's collection", async () => {
    const h = rt.renderHook(() => useTeamScoutEntries("T1"));
    await rt.settle();
    expect(h.result.current.entries).toEqual(ftcDocsToScoutEntries([ftcDoc("E-1"), ftcDoc("E-2", { matchNumber: 4 })]));
    expect(subscribeTeam).not.toHaveBeenCalled();
    expect(ctl.api).toEqual(["/api/snapshot/entries?program=ftc&chunk=0"]);
    h.unmount();
  });

  it("a saved entry is laid over at once through `getOne`; a deleted one disappears", async () => {
    getOne.mockResolvedValue(ftcDocsToScoutEntries([ftcDoc("NEW-1", { matchNumber: 9 })])[0]);
    const h = rt.renderHook(() => useTeamScoutEntries("T1"));
    await rt.settle();
    await saveEntry("T1", "u1", { source: "practice" } as never, "ftc" as never);
    await rt.settle();
    expect(save).toHaveBeenCalledTimes(1);
    expect(getOne).toHaveBeenCalledWith("NEW-1");
    expect(h.result.current.entries.map((e) => e.id)).toEqual(["E-1", "E-2", "NEW-1"]);
    await deleteEntry("E-1", "ftc" as never);
    await rt.settle();
    expect(h.result.current.entries.map((e) => e.id)).toEqual(["E-2", "NEW-1"]);
    h.unmount();
  });

  it("a port that cannot convert rows or read one entry reads directly", async () => {
    port({ getOne: undefined });
    const h = rt.renderHook(() => useTeamScoutEntries("T1"));
    await rt.settle();
    expect(ctl.api).toEqual([]);
    expect(h.result.current.entries.map((e) => e.id)).toEqual(["DIRECT-1"]);
    h.unmount();
  });
});
