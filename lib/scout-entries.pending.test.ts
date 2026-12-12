// T-272: the shell's "N pending sync" chip counts this device's unsynced entries from the local cache only, so it bills no read.
import { describe, expect, it, vi } from "vitest";

vi.mock("firebase/firestore", async () => (await import("@/test-stubs/fake-firestore")).fakeFirestoreModule);
vi.mock("@/lib/firebase/client", () => ({ db: { fake: true }, auth: { currentUser: { uid: "u1" } }, isFirebaseConfigured: () => true }));
vi.mock("@/lib/program/data", () => ({ useProgramData: () => null, programData: () => null }));
vi.mock("@/lib/program/context", () => ({ useProgram: () => "frc", useProgramConfig: () => ({ connection: { features: { live: true, practice: true } } }) }));
vi.mock("@/lib/team-roster", () => ({ loadRosterExtras: async () => ({ members: [], denied: false }) }));
vi.mock("@/lib/personal/scope", () => ({ personalScopeUid: () => null }));

import * as fake from "@/test-stubs/fake-firestore";
import { subscribeEntries, subscribePendingEntryCount } from "@/lib/scout-entries";
import { rebuiltDoc } from "@/lib/analytics/cs-test-fixtures";
import { currentReadFailures } from "@/lib/read-failures";

const TEAM = "T-pending";
const EVENT = "2026lake";
const entry = (match: string, event = EVENT, over: Record<string, unknown> = {}) => ({ ...rebuiltDoc({ event, match, team: "254" }), teamId: TEAM, scoutId: "u1", ...over });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

function watch(eventCode = EVENT) {
  const counts: number[] = [];
  const stop = subscribePendingEntryCount(TEAM, eventCode, (n) => counts.push(n));
  return { counts, stop, last: () => counts[counts.length - 1] };
}

describe("subscribePendingEntryCount (the pending-sync chip)", () => {
  it("bills no read, where the event listener it replaces billed every entry of the event", async () => {
    fake.resetFake();
    for (let i = 1; i <= 5; i++) fake.seed(`scouting/e${i}`, entry(`q${i}`));
    const chip = watch();
    await flush();
    expect(chip.last()).toBe(0);
    expect(fake.billing.total).toBe(0);
    chip.stop();

    const stop = subscribeEntries(TEAM, EVENT, () => {});
    await flush();
    expect(fake.billing.byCollection["scouting"]).toBe(5);
    stop();
  });

  it("counts a save waiting for the server, and drops it once the server confirms it", async () => {
    fake.resetFake();
    fake.seed("scouting/e1", entry("q1"));
    const chip = watch();
    await flush();
    expect(chip.last()).toBe(0);

    fake.writePending("scouting/new1", entry("q2"));
    fake.writePending("scouting/new2", entry("q3"));
    await flush();
    expect(chip.last()).toBe(2);

    fake.acknowledge("scouting/new1");
    await flush();
    expect(chip.last()).toBe(1);
    fake.acknowledge("scouting/new2");
    await flush();
    expect(chip.last()).toBe(0);
    expect(fake.billing.total).toBe(0);
    chip.stop();
  });

  it("counts only the chosen event and the team's own rows, every source as before", async () => {
    fake.resetFake();
    const chip = watch();
    const other = watch("2026arli");
    await flush();
    fake.writePending("scouting/here", entry("q1"));
    fake.writePending("scouting/practice", entry("q2", EVENT, { source: "practice" }));
    fake.writePending("scouting/elsewhere", entry("q3", "2026arli"));
    fake.writePending("scouting/foreign", entry("q4", EVENT, { teamId: "OTHER" }));
    await flush();
    expect(chip.last()).toBe(2);
    expect(other.last()).toBe(1);
    chip.stop();
    other.stop();
  });

  it("stops listening when unsubscribed", async () => {
    fake.resetFake();
    const chip = watch();
    await flush();
    expect(fake.activeListeners()).toBe(1);
    chip.stop();
    expect(fake.activeListeners()).toBe(0);
  });

  it("reports a failed read in the shell's banner instead of failing silently", async () => {
    fake.resetFake();
    fake.failNext("unavailable");
    const chip = watch();
    await flush();
    expect(chip.counts).toEqual([]);
    expect(currentReadFailures().some((f) => f.path?.includes("pending sync"))).toBe(true);
    chip.stop();
  });
});
