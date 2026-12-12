import { describe, expect, it } from "vitest";
import { csRowsToSlots, planAssignmentWrite, slotsToCsRows, type CsAssignmentRow } from "@/data/cs/assignments";
import type { ScheduleSlot } from "@/lib/scheduler/types";

// T-336: a match assignment set by hand can carry the scout's alliance role; the rows store it as `allianceRole` (additive: rows without it read as before).

const ctx = { teamId: "t1", eventKey: "2026test", actorUid: "admin", now: 1_000, scoutNames: new Map([["a", "Ada"], ["b", "Bo"]]) };
const slot = (s: ScheduleSlot["slot"], teamNumber: number, scoutUid: string, role?: string): ScheduleSlot => ({ matchType: "Qualification", matchNumber: 7, slot: s, teamNumber, scoutUid, ...(role ? { role } : {}) });
const rowsOf = (docs: ReturnType<typeof slotsToCsRows>): CsAssignmentRow[] => docs.map((data, i) => ({ id: `r${i}`, data }));

describe("alliance role on match assignment rows", () => {
  it("writes allianceRole only when the slot has a role", () => {
    const [withRole, without] = slotsToCsRows([slot("red1", 1111, "a", "hive"), slot("red2", 2222, "b")], ctx);
    expect(withRole.allianceRole).toBe("hive");
    expect("allianceRole" in without).toBe(false);
  });

  it("reads the role back into the slot, and nothing for rows without one", () => {
    const slots = csRowsToSlots(rowsOf(slotsToCsRows([slot("red1", 1111, "a", "hive"), slot("red2", 2222, "b")], ctx)));
    expect(slots.find((s) => s.teamNumber === 1111)?.role).toBe("hive");
    expect("role" in slots.find((s) => s.teamNumber === 2222)!).toBe(false);
  });

  it("patches a row whose only change is its role, and plans nothing more when roles are unchanged", () => {
    const existing = rowsOf(slotsToCsRows([slot("red1", 1111, "a", "hive"), slot("red2", 2222, "b")], ctx));
    const same = planAssignmentWrite(existing, slotsToCsRows([slot("red1", 1111, "a", "hive"), slot("red2", 2222, "b")], ctx));
    expect(same).toEqual({ create: [], update: [], remove: [] });
    const changed = planAssignmentWrite(existing, slotsToCsRows([slot("red1", 1111, "a", "garden"), slot("red2", 2222, "b", "hive")], ctx));
    expect(changed.create).toEqual([]);
    expect(changed.remove).toEqual([]);
    expect(changed.update).toEqual([
      { id: "r0", patch: { allianceRole: "garden" } },
      { id: "r1", patch: { allianceRole: "hive" } },
    ]);
  });

  it("a re-pointed row takes the wanted role, and a cleared role is written as null", () => {
    const existing = rowsOf(slotsToCsRows([slot("red1", 1111, "a", "hive")], ctx));
    const plan = planAssignmentWrite(existing, slotsToCsRows([slot("red1", 1111, "b")], ctx));
    expect(plan.update).toHaveLength(1);
    expect(plan.update[0].patch).toMatchObject({ scoutId: "b", allianceRole: null });
  });
});
