// READ REDUCTION 2b, practice sessions in the browser: the team's session lists keep their output when the snapshot serves them, read NOTHING from Firestore on that path,
// lay this device's own writes over it at once, fall back to the direct read on any failure but the quota, and never use another team's rows. A program with its own session
// store (the port) is used so the member-matching extras stay out of the way; the root program shares the same hook.
import { beforeEach, describe, expect, it, vi } from "vitest";

const ctl = vi.hoisted(() => ({
  config: { snapshots: { sessions: true } } as Record<string, unknown> | null,
  gate: null as Promise<void> | null,
  api: [] as string[],
  handler: (() => ({})) as (path: string) => unknown,
  program: "ftc",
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
vi.mock("@/lib/memberships/client", () => ({ membershipsEnabled: async () => false, useMembershipsEnabled: () => false, membershipApi: {},
  publicConfigOnce: async () => {
    if (ctl.gate) await ctl.gate;
    return ctl.config;
  },
}));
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

import * as rt from "@/test-stubs/hook-runtime";
import { ApiError } from "@/lib/api-client";
import { ftcDocsToPracticeSessions } from "@/lib/ftc/practice";
import { resetSnapshotClientForTests } from "@/lib/snapshot/client";
import { noteSessionWrite, resetSessionOverlayForTests } from "@/lib/snapshot/session-overlay";
import { resetSessionTouchCopiesForTests, updatePracticeSession, useAllTeamPracticeSessions, useTeamPracticeSessions, type PracticeSession } from "@/lib/practice-sessions";

const doc = (id: string, over: Record<string, unknown> = {}) => ({ id, data: { teamId: "T1", uid: "u1", kind: "solo", status: "completed", libraryMatchId: "m1", alliance: "red", startedAt: "2026-01-01T00:00:00.000Z", ...over } });
const meta = (rows: unknown[], over: Record<string, unknown> = {}) => ({ ok: true, dataset: "sessions", program: "ftc", teamId: "T1", builtAt: Date.now(), buildId: "b1", chunk: 0, chunks: 1, stale: false, refreshWaitMs: null, rows, ...over });

// The program data must be ONE object across renders (a new one each render would re-run every effect that depends on it).
const withPort = (practice: Record<string, unknown>) => {
  ctl.data = { practice, members: { subscribe: () => () => undefined } };
};
const subscribeTeamSessions = vi.fn();
const getSession = vi.fn();
const updateSession = vi.fn();

beforeEach(() => {
  ctl.config = { snapshots: { sessions: true } };
  ctl.gate = null;
  ctl.api = [];
  ctl.program = "ftc";
  ctl.handler = () => meta([doc("PS-1"), doc("PS-2", { kind: "live" }), doc("PS-3", { status: "in-progress" })]);
  subscribeTeamSessions.mockReset().mockImplementation((_team: string, onData: (s: PracticeSession[]) => void) => {
    onData(ftcDocsToPracticeSessions([doc("DIRECT-1")]));
    return () => undefined;
  });
  getSession.mockReset();
  updateSession.mockReset().mockResolvedValue(undefined);
  withPort({ snapshotRows: ftcDocsToPracticeSessions, subscribeTeamSessions, getSession, updateSession });
  resetSnapshotClientForTests();
  resetSessionOverlayForTests();
  resetSessionTouchCopiesForTests();
});

describe("the sessions snapshot switch ON", () => {
  it("serves the team's solo sessions from the route and reads Firestore for none of them", async () => {
    const h = rt.renderHook(() => useTeamPracticeSessions("T1"));
    await rt.settle();
    expect(h.result.current.loaded).toBe(true);
    expect(h.result.current.error).toBeNull();
    expect(h.result.current.sessions.map((s) => s.id).sort()).toEqual(["PS-1", "PS-3"]); // solo only, any status
    expect(subscribeTeamSessions).not.toHaveBeenCalled();
    expect(ctl.api).toEqual(["/api/snapshot/sessions?program=ftc&chunk=0"]);
    h.unmount();
  });

  it("the all-sessions list keeps every kind and status, in the converter's own shape", async () => {
    const h = rt.renderHook(() => useAllTeamPracticeSessions("T1"));
    await rt.settle();
    expect(h.result.current.sessions).toEqual(ftcDocsToPracticeSessions([doc("PS-1"), doc("PS-2", { kind: "live" }), doc("PS-3", { status: "in-progress" })]));
    expect(subscribeTeamSessions).not.toHaveBeenCalled();
    h.unmount();
  });

  it("reads nothing, not even the snapshot, while the switch is still unknown", async () => {
    let open: () => void = () => undefined;
    ctl.gate = new Promise<void>((resolve) => (open = resolve));
    const h = rt.renderHook(() => useTeamPracticeSessions("T1"));
    await rt.settle(2);
    expect(h.result.current.loaded).toBe(false);
    expect(subscribeTeamSessions).not.toHaveBeenCalled();
    expect(ctl.api).toEqual([]);
    open();
    await rt.settle();
    expect(h.result.current.loaded).toBe(true);
    expect(subscribeTeamSessions).not.toHaveBeenCalled();
    h.unmount();
  });

  it("this device's own write shows at once: a session finished after the snapshot was built replaces the snapshot's row", async () => {
    getSession.mockResolvedValue(ftcDocsToPracticeSessions([doc("PS-3", { status: "completed", accuracy: 88 })])[0]);
    const h = rt.renderHook(() => useTeamPracticeSessions("T1"));
    await rt.settle();
    expect(h.result.current.sessions.find((s) => s.id === "PS-3")?.status).toBe("in-progress");
    await updatePracticeSession("PS-3", { status: "completed" }, undefined, "ftc" as never);
    await rt.settle();
    expect(updateSession).toHaveBeenCalledTimes(1);
    expect(getSession).toHaveBeenCalledTimes(1); // one read of the one document
    expect(h.result.current.sessions.find((s) => s.id === "PS-3")?.status).toBe("completed");
    expect(h.result.current.sessions).toHaveLength(2);
    h.unmount();
  });

  it("a session this device deleted disappears at once, with no read", async () => {
    const h = rt.renderHook(() => useAllTeamPracticeSessions("T1"));
    await rt.settle();
    noteSessionWrite("ftc", "PS-3", { deleted: true });
    await rt.settle();
    expect(h.result.current.sessions.map((s) => s.id)).not.toContain("PS-3");
    expect(getSession).not.toHaveBeenCalled();
    h.unmount();
  });

  it("a snapshot built clearly after the write is trusted: nothing is read for the write", async () => {
    ctl.handler = () => meta([doc("PS-1")], { builtAt: Date.now() + 10 * 60_000 });
    noteSessionWrite("ftc", "PS-1");
    const h = rt.renderHook(() => useTeamPracticeSessions("T1"));
    await rt.settle();
    expect(getSession).not.toHaveBeenCalled();
    expect(h.result.current.sessions.map((s) => s.id)).toEqual(["PS-1"]);
    h.unmount();
  });

  it("any failure but the quota falls back to the direct read", async () => {
    ctl.handler = () => new ApiError("boom", 500, "server_error", null);
    const h = rt.renderHook(() => useTeamPracticeSessions("T1"));
    await rt.settle();
    expect(subscribeTeamSessions).toHaveBeenCalledTimes(1);
    expect(h.result.current.sessions.map((s) => s.id)).toEqual(["DIRECT-1"]);
    h.unmount();
  });

  it("the daily quota keeps what is on screen and does not fall back to Firestore", async () => {
    ctl.handler = () => new ApiError("over quota", 503, "quota_exceeded", null);
    const h = rt.renderHook(() => useTeamPracticeSessions("T1"));
    await rt.settle();
    expect(subscribeTeamSessions).not.toHaveBeenCalled();
    expect(h.result.current.sessions).toEqual([]);
    expect(h.result.current.loaded).toBe(true);
    h.unmount();
  });

  it("rows for another team are never used: the direct read answers instead", async () => {
    ctl.handler = () => meta([doc("OTHER", { teamId: "T2" })], { teamId: "T2" });
    const h = rt.renderHook(() => useTeamPracticeSessions("T1"));
    await rt.settle();
    expect(h.result.current.sessions.map((s) => s.id)).toEqual(["DIRECT-1"]);
    h.unmount();
  });

  it("a program whose port cannot convert the rows reads directly, and so does no team", async () => {
    withPort({ subscribeTeamSessions, getSession, updateSession });
    const a = rt.renderHook(() => useTeamPracticeSessions("T1"));
    await rt.settle();
    expect(ctl.api).toEqual([]);
    expect(subscribeTeamSessions).toHaveBeenCalledTimes(1);
    a.unmount();
    withPort({ snapshotRows: ftcDocsToPracticeSessions, subscribeTeamSessions, getSession, updateSession });
    const b = rt.renderHook(() => useTeamPracticeSessions(null));
    await rt.settle();
    expect(ctl.api).toEqual([]);
    expect(b.result.current.sessions).toEqual([]);
    expect(b.result.current.loaded).toBe(true);
    b.unmount();
  });
});

describe("the sessions snapshot switch OFF (or missing)", () => {
  it.each([[{ snapshots: { sessions: false } }], [{}], [null]])("reads Firestore directly, exactly as before (%j)", async (config) => {
    ctl.config = config as Record<string, unknown> | null;
    const h = rt.renderHook(() => useTeamPracticeSessions("T1"));
    await rt.settle();
    expect(subscribeTeamSessions).toHaveBeenCalledTimes(1);
    expect(ctl.api).toEqual([]);
    expect(h.result.current.sessions.map((s) => s.id)).toEqual(["DIRECT-1"]);
    h.unmount();
  });
});
