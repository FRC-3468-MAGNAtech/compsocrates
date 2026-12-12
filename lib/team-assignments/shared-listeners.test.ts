// T-240 (c) option 1: every mounted assignments hook of one team shares one set of listeners per tab (the shell's watcher, Recap, the profile and achievements used
// to open their own). Same answers as one hook alone; the listeners close when the last reader leaves.
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async () => (await import("@/test-stubs/hook-runtime")).hookMock(await vi.importActual<typeof import("react")>("react")));
vi.mock("firebase/firestore", async () => (await import("@/test-stubs/fake-firestore")).fakeFirestoreModule);
vi.mock("@/lib/firebase/client", () => ({ db: { fake: true }, auth: { currentUser: { uid: "u1" } }, isFirebaseConfigured: () => true }));
vi.mock("@/lib/program/data", () => ({ useProgramData: () => null, programData: () => null }));
vi.mock("@/lib/program/context", () => ({ useProgram: () => "frc", useProgramConfig: () => ({ connection: { features: { assignments: true } } }) }));

import * as fake from "@/test-stubs/fake-firestore";
import * as rt from "@/test-stubs/hook-runtime";
import { useTeamAssignmentSlots } from "@/lib/scout-status/use-assignments";
import { useTeamAssignmentDocs } from "@/lib/team-assignments/store";

function seedTeam(teamId: string): void {
  const row = (teamNumber: number, scoutId: string) => ({ teamId, eventKey: "2026arli", teamNumber, scoutId, scoutName: scoutId, assignedBy: "a", assignedAt: 1, scoutHumanPlayer: false });
  fake.seed(`matchAssignments/m1-${teamId}`, { ...row(254, "s1"), matchKey: "2026arli_qm1" });
  fake.seed(`matchAssignments/m2-${teamId}`, { ...row(971, "s2"), matchKey: "2026arli_qm2" });
  fake.seed(`matchAssignments/mirror-${teamId}`, { ...row(118, "s1"), matchKey: "team", assignmentType: "team" });
  fake.seed(`pitAssignments/p1-${teamId}`, row(254, "s2"));
  fake.seed(`teamAssignments/t1-${teamId}`, row(118, "s1"));
}

const slotsView = (m: Map<string, { teamNumber?: number }[]>) => [...m].map(([k, v]) => [k, v.length]);

describe("assignments hooks share their listeners per team (T-240 (c))", () => {
  it("two of each hook open one set of listeners and read what one of each reads", async () => {
    fake.resetFake();
    seedTeam("T1");
    const slotsA = rt.renderHook(() => useTeamAssignmentSlots("T1"));
    const docsA = rt.renderHook(() => useTeamAssignmentDocs("T1"));
    await rt.settle();
    expect(fake.activeListeners()).toBe(4); // matchAssignments, plus pit, team and the mirror
    const oneBilled = fake.billing.total;
    expect(oneBilled).toBeGreaterThan(0);

    const slotsB = rt.renderHook(() => useTeamAssignmentSlots("T1"));
    const docsB = rt.renderHook(() => useTeamAssignmentDocs("T1"));
    await rt.settle();
    expect(fake.activeListeners()).toBe(4);
    expect(fake.billing.total).toBe(oneBilled);

    expect(slotsB.result.current.loaded).toBe(true);
    expect(slotsView(slotsB.result.current.slotsByEvent)).toEqual(slotsView(slotsA.result.current.slotsByEvent));
    expect(slotsView(slotsA.result.current.slotsByEvent)).toEqual([["2026arli", 2]]);
    expect(docsB.result.current.loaded).toBe(true);
    expect(docsB.result.current.docs).toEqual(docsA.result.current.docs);
    expect(docsA.result.current.docs.map((d) => d.kind).sort()).toEqual(["pit", "teamStrategy"]);

    slotsA.unmount();
    docsA.unmount();
    expect(fake.activeListeners()).toBe(4);
    slotsB.unmount();
    docsB.unmount();
    expect(fake.activeListeners()).toBe(0);
  });

  it("a write reaches every mounted reader through the one listener", async () => {
    fake.resetFake();
    seedTeam("T2");
    const a = rt.renderHook(() => useTeamAssignmentDocs("T2"));
    const b = rt.renderHook(() => useTeamAssignmentDocs("T2"));
    await rt.settle();
    fake.write("pitAssignments/p2-T2", { teamId: "T2", eventKey: "2026arli", teamNumber: 971, scoutId: "s3", scoutName: "s3", assignedBy: "a", assignedAt: 2, scoutHumanPlayer: false });
    await rt.settle();
    const pitTeams = (docs: typeof a.result.current.docs) => docs.find((d) => d.kind === "pit")!.current!.teams.map((t) => t.teamNumber);
    expect(pitTeams(a.result.current.docs)).toEqual([254, 971]);
    expect(pitTeams(b.result.current.docs)).toEqual([254, 971]);
    a.unmount();
    b.unmount();
  });

  it("different teams keep their own listeners", async () => {
    fake.resetFake();
    seedTeam("T3");
    seedTeam("T4");
    const a = rt.renderHook(() => useTeamAssignmentDocs("T3"));
    const b = rt.renderHook(() => useTeamAssignmentDocs("T4"));
    await rt.settle();
    expect(fake.activeListeners()).toBe(6);
    a.unmount();
    expect(fake.activeListeners()).toBe(3);
    b.unmount();
    expect(fake.activeListeners()).toBe(0);
  });

  it("a failed listener empties its part for every reader and still counts as answered", async () => {
    fake.resetFake();
    seedTeam("T5");
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const warns = vi.spyOn(console, "warn").mockImplementation(() => {});
    const a = rt.renderHook(() => useTeamAssignmentDocs("T5"));
    const b = rt.renderHook(() => useTeamAssignmentDocs("T5"));
    await rt.settle();
    expect(a.result.current.docs).toHaveLength(2);
    fake.failAllListeners("permission-denied");
    await rt.settle();
    expect(a.result.current).toEqual({ docs: [], loaded: true });
    expect(b.result.current).toEqual({ docs: [], loaded: true });
    a.unmount();
    b.unmount();
    errors.mockRestore();
    warns.mockRestore();
  });
});
