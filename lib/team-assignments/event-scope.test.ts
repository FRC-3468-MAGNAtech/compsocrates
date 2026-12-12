// T-251: the shell's new-assignment watcher reads only the team's active events, live, through its own event-scoped listeners (shared per tab, team and event set),
// instead of the team-wide ones every event the team ever had would fill.
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async () => (await import("@/test-stubs/hook-runtime")).hookMock(await vi.importActual<typeof import("react")>("react")));
vi.mock("firebase/firestore", async () => (await import("@/test-stubs/fake-firestore")).fakeFirestoreModule);
vi.mock("@/lib/firebase/client", () => ({ db: { fake: true }, auth: { currentUser: { uid: "u1" } }, isFirebaseConfigured: () => true }));
vi.mock("@/lib/program/data", () => ({ useProgramData: () => null, programData: () => null }));
vi.mock("@/lib/program/context", () => ({ useProgram: () => "frc", useProgramConfig: () => ({ connection: { features: { assignments: true } } }) }));

import * as fake from "@/test-stubs/fake-firestore";
import * as rt from "@/test-stubs/hook-runtime";
import { eventScopeKeys, useEventAssignmentDocs, useTeamAssignmentDocs } from "@/lib/team-assignments/store";

const row = (teamId: string, eventKey: string, teamNumber: number, scoutId: string) => ({ teamId, eventKey, teamNumber, scoutId, scoutName: scoutId, assignedBy: "a", assignedAt: 1, scoutHumanPlayer: false });

/** One current event (2026arli) and an old one (2025txho) with many more rows, as a team that has scouted a season would have. */
function seed(teamId: string): void {
  fake.seed(`pitAssignments/now-${teamId}`, row(teamId, "2026arli", 254, "s1"));
  fake.seed(`teamAssignments/now-${teamId}`, row(teamId, "2026arli", 118, "s1"));
  fake.seed(`matchAssignments/mirror-now-${teamId}`, { ...row(teamId, "2026arli", 118, "s1"), matchKey: "team", assignmentType: "team" });
  for (let i = 0; i < 12; i += 1) {
    fake.seed(`pitAssignments/old${i}-${teamId}`, row(teamId, "2025txho", 1000 + i, "s2"));
    fake.seed(`teamAssignments/old${i}-${teamId}`, row(teamId, "2025txho", 2000 + i, "s2"));
  }
}

const ARLI = ["2026arli"] as const;

describe("T-251: the watcher's event-scoped assignment docs", () => {
  it("reads only the active event's rows, a fraction of the team-wide read, and gives the same docs for that event", async () => {
    fake.resetFake();
    seed("T1");
    const scoped = rt.renderHook(() => useEventAssignmentDocs("T1", ARLI));
    await rt.settle();
    expect(fake.activeListeners()).toBe(3);
    const scopedBilled = fake.billing.total;
    expect(scoped.result.current.loaded).toBe(true);
    expect(scoped.result.current.docs.map((d) => `${d.eventCode}:${d.kind}`).sort()).toEqual(["2026arli:pit", "2026arli:teamStrategy"]);
    scoped.unmount();

    fake.resetFake();
    seed("T1");
    const wide = rt.renderHook(() => useTeamAssignmentDocs("T1"));
    await rt.settle();
    expect(fake.billing.total).toBeGreaterThan(scopedBilled * 5);
    expect(wide.result.current.docs.filter((d) => d.eventCode === "2026arli")).toEqual(scoped.result.current.docs);
    wide.unmount();
  });

  it("stays live: a publish for the event reaches it, a write to another event does not", async () => {
    fake.resetFake();
    seed("T2");
    const h = rt.renderHook(() => useEventAssignmentDocs("T2", ARLI));
    await rt.settle();
    fake.write("pitAssignments/new-T2", row("T2", "2026arli", 971, "s3"));
    fake.write("pitAssignments/other-T2", row("T2", "2025txho", 3000, "s3"));
    await rt.settle();
    const pit = h.result.current.docs.find((d) => d.kind === "pit")!;
    expect(pit.current!.teams.map((t) => t.teamNumber).sort()).toEqual([254, 971]);
    expect(h.result.current.docs.every((d) => d.eventCode === "2026arli")).toBe(true);
    h.unmount();
  });

  it("two readers of the same events share one set of listeners; no active event reads nothing", async () => {
    fake.resetFake();
    seed("T3");
    const a = rt.renderHook(() => useEventAssignmentDocs("T3", ARLI));
    const b = rt.renderHook(() => useEventAssignmentDocs("T3", ["2026arli"]));
    await rt.settle();
    expect(fake.activeListeners()).toBe(3);
    a.unmount();
    b.unmount();
    expect(fake.activeListeners()).toBe(0);
    const none = rt.renderHook(() => useEventAssignmentDocs("T3", []));
    await rt.settle();
    expect(fake.activeListeners()).toBe(0);
    expect(fake.billing.total).toBeGreaterThan(0); // from the readers above only
    expect(none.result.current).toEqual({ docs: [], loaded: true });
    none.unmount();
  });

  it("more aliases than one `in` query takes fall back to the team-wide listeners, still filtered to the events", async () => {
    expect(eventScopeKeys(["2026arli"])).toEqual([...eventScopeKeys(["2026arli"])!].sort());
    const many = Array.from({ length: 31 }, (_, i) => `2026e${String(i).padStart(2, "0")}`);
    expect(eventScopeKeys(many)).toBeNull();
    fake.resetFake();
    seed("T4");
    const h = rt.renderHook(() => useEventAssignmentDocs("T4", [...many, "2026arli"]));
    await rt.settle();
    expect(fake.activeListeners()).toBe(3);
    expect(h.result.current.docs.map((d) => d.eventCode)).toEqual(["2026arli", "2026arli"]);
    h.unmount();
  });
});
