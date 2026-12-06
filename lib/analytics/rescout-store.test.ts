import { beforeEach, describe, expect, it, vi } from "vitest";

// T-125: the re-scout store reads and writes each program's own `accuracyRescouts` collection: the default program's stays at the root (unchanged), the other's is
// `programs/ftc/accuracyRescouts`. The remembered per-team copy (5 minutes) is kept apart per program.
const m = vi.hoisted(() => ({
  addDoc: vi.fn(),
  deleteDoc: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  updateDoc: vi.fn(),
  batchUpdate: vi.fn(),
  batchSet: vi.fn(),
  batchCommit: vi.fn(),
}));
vi.mock("@/lib/firebase/client", () => ({ db: { fake: true }, isFirebaseConfigured: () => true }));
vi.mock("@/lib/program/context", () => ({ useProgram: () => "frc" }));
vi.mock("@/lib/firebase/metered", () => ({
  addDoc: m.addDoc,
  deleteDoc: m.deleteDoc,
  getDoc: m.getDoc,
  getDocs: m.getDocs,
  onSnapshot: vi.fn(),
  query: (ref: unknown) => ref,
  updateDoc: m.updateDoc,
  where: vi.fn(),
  writeBatch: () => ({ update: m.batchUpdate, set: m.batchSet, commit: m.batchCommit }),
}));
vi.mock("@/lib/firebase/paths", async () => {
  const actual = await vi.importActual<typeof import("@/lib/firebase/paths")>("@/lib/firebase/paths");
  return {
    ...actual,
    programCollection: (_db: unknown, program: "frc" | "ftc", name: string) => ({ path: actual.programPath(program, name) }),
    programDoc: (_db: unknown, program: "frc" | "ftc", name: string, ...ids: string[]) => ({ path: [actual.programPath(program, name), ...ids].join("/") }),
  };
});

import { applyRescoutPatches, createRescout, deleteRescout, getRescout, submitRescoutAlliance } from "@/lib/analytics/use-accuracy-rescouts";
import { forgetTeamRescouts, loadTeamRescouts } from "@/lib/analytics/team-rescouts";

const input = { teamId: "T1", eventKey: "e", eventName: "E", matchKey: "q5", matchLabel: "Q5", game: "G", alliance: "red" as const, teamNumber: 1, scoutId: "u", scoutName: "S", originalScouts: [], originalScoutIds: [], originalAccuracy: null };

beforeEach(() => {
  vi.clearAllMocks();
  forgetTeamRescouts();
  m.addDoc.mockResolvedValue({ id: "new1" });
  m.getDoc.mockResolvedValue({ exists: () => false });
  m.getDocs.mockResolvedValue({ docs: [] });
  m.deleteDoc.mockResolvedValue(undefined);
  m.updateDoc.mockResolvedValue(undefined);
  m.batchCommit.mockResolvedValue(undefined);
});

describe("re-scout writes go to the program's own collection", () => {
  it("createRescout: the default program's collection is the root one, the other's is namespaced", async () => {
    await createRescout("frc", input);
    await createRescout("ftc", input);
    expect(m.addDoc.mock.calls.map((c) => c[0].path)).toEqual(["accuracyRescouts", "programs/ftc/accuracyRescouts"]);
    expect(m.addDoc.mock.calls[1][1]).toMatchObject({ teamId: "T1", status: "pending" });
  });

  it("getRescout reads one request by id from that program's collection", async () => {
    await getRescout("ftc", "abc");
    await getRescout("frc", "abc");
    expect(m.getDoc.mock.calls.map((c) => c[0].path)).toEqual(["programs/ftc/accuracyRescouts/abc", "accuracyRescouts/abc"]);
  });

  it("submitRescoutAlliance updates the anchor and writes the other robots' requests in one batch of that program", async () => {
    await submitRescoutAlliance("ftc", "anchor", { status: "submitted" }, [{ id: "anchor-2", data: { teamNumber: 2 } }]);
    expect(m.batchUpdate.mock.calls[0][0].path).toBe("programs/ftc/accuracyRescouts/anchor");
    expect(m.batchSet.mock.calls[0][0].path).toBe("programs/ftc/accuracyRescouts/anchor-2");
    expect(m.batchCommit).toHaveBeenCalledTimes(1);
  });

  it("deleteRescout deletes in that program, and falls back to marking it deleted there when the rules refuse", async () => {
    await deleteRescout("ftc", "x");
    expect(m.deleteDoc.mock.calls[0][0].path).toBe("programs/ftc/accuracyRescouts/x");
    m.deleteDoc.mockRejectedValueOnce(new Error("permission-denied"));
    await deleteRescout("ftc", "y");
    expect(m.updateDoc.mock.calls[0][0].path).toBe("programs/ftc/accuracyRescouts/y");
    expect(m.updateDoc.mock.calls[0][1]).toMatchObject({ status: "deleted" });
  });

  it("applyRescoutPatches writes each patch to that program's request", async () => {
    await applyRescoutPatches("ftc", [{ id: "p1", patch: { accuracy: 97 } }]);
    await applyRescoutPatches("frc", [{ id: "p1", patch: { accuracy: 97 } }]);
    expect(m.updateDoc.mock.calls.map((c) => c[0].path)).toEqual(["programs/ftc/accuracyRescouts/p1", "accuracyRescouts/p1"]);
  });
});

describe("the remembered team re-scouts", () => {
  it("reads each program's own collection and remembers each program's copy apart", async () => {
    await loadTeamRescouts("frc", "T1");
    await loadTeamRescouts("ftc", "T1");
    expect(m.getDocs.mock.calls.map((c) => c[0].path)).toEqual(["accuracyRescouts", "programs/ftc/accuracyRescouts"]);
    await loadTeamRescouts("ftc", "T1");
    await loadTeamRescouts("frc", "T1");
    expect(m.getDocs).toHaveBeenCalledTimes(2); // both served from memory
  });

  it("forgets one program's copy of a team, or everything", async () => {
    await loadTeamRescouts("frc", "T1");
    await loadTeamRescouts("ftc", "T1");
    forgetTeamRescouts("ftc", "T1");
    await loadTeamRescouts("frc", "T1");
    expect(m.getDocs).toHaveBeenCalledTimes(2);
    await loadTeamRescouts("ftc", "T1");
    expect(m.getDocs).toHaveBeenCalledTimes(3);
    forgetTeamRescouts();
    await loadTeamRescouts("frc", "T1");
    expect(m.getDocs).toHaveBeenCalledTimes(4);
  });

  it("answers an empty list, and does not remember it, when the read fails", async () => {
    m.getDocs.mockRejectedValueOnce(new Error("permission-denied"));
    expect(await loadTeamRescouts("ftc", "T1")).toEqual([]);
    await loadTeamRescouts("ftc", "T1");
    expect(m.getDocs).toHaveBeenCalledTimes(2);
  });
});
