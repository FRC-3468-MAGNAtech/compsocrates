import type { AssignmentsDoc } from "@/lib/assignments";
import type { ScheduleSlot } from "@/lib/scheduler/types";

/**
 * A namespaced program's published match schedules (one doc per event) as the team-wide slot map `useTeamAssignmentSlots` returns, keyed by event code.
 * Only the event schedule counts: a version built from the practice library or a live session is not a slot at an event. An event with no published
 * version has no entry.
 */
export function slotsByEventFromDocs(docs: readonly AssignmentsDoc[]): Map<string, ScheduleSlot[]> {
  const out = new Map<string, ScheduleSlot[]>();
  for (const doc of docs) {
    if (!doc.eventCode || !doc.current || doc.current.settings.matchSource !== "event") continue;
    out.set(doc.eventCode, [...(out.get(doc.eventCode) ?? []), ...doc.current.slots]);
  }
  return out;
}
