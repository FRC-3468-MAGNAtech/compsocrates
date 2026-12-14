import { distinctEventKeys, type EventKeyShape } from "@/lib/events/event-key";
import type { ScheduleSlot } from "@/lib/scheduler/types";
import type { TeamAssignmentsDoc } from "@/lib/team-assignments/model";

// T-054: a profile's "events attended" is derived from Assignments. A person attended an event when a published scouting assignment names them
// there: a match slot, a pit scouting team or a team strategy team. Pure functions over data the app already loads; no Firebase here.
// The attendance checklist on the Assignments page is the other source: `computeProfileStats` adds the events it lists the person on (T-226).

export type AssignedEventsInput = {
  uid: string;
  /** Published match slots by event code (`useTeamAssignmentSlots`). Practice-library sources are not event slots and never appear here. */
  slotsByEvent: ReadonlyMap<string, readonly Pick<ScheduleSlot, "scoutUid">[]>;
  /** Published pit scouting and team strategy docs of the team, every event (`useTeamAssignmentDocs`). */
  teamDocs: readonly TeamAssignmentsDoc[];
};

/**
 * The same events as `assignedEventCodes`, in one spelling per event (`canonicalEventKey`, so an alias or a letter-case difference cannot list an event twice),
 * newest key first: what the Assignments > Past Team Members cards show (T-055). Keys with no season are kept (they are still events the person worked).
 */
export function assignedEventKeys(input: AssignedEventsInput, keyShape: EventKeyShape): string[] {
  return distinctEventKeys(keyShape, assignedEventCodes(input)).sort((a, b) => b.localeCompare(a));
}

/**
 * T-390: the event codes (as stored) where the TEAM published any assignment (a filled match slot, or a pit scouting or team strategy team with someone on it).
 * An attendance-checklist entry counts only at one of these events, so events imported for practice scouting (no assignments) never count as attended.
 */
export function teamAssignedEventCodes({ slotsByEvent, teamDocs }: Omit<AssignedEventsInput, "uid">): string[] {
  const codes = new Set<string>();
  for (const [eventCode, slots] of slotsByEvent) {
    if (eventCode && slots.some((s) => !!s.scoutUid)) codes.add(eventCode);
  }
  for (const doc of teamDocs) {
    if (doc.eventCode && doc.current?.teams.some((row) => row.scoutUids.length > 0)) codes.add(doc.eventCode);
  }
  return [...codes];
}

/**
 * The event codes (as stored; the caller canonicalizes) where the person has a published assignment. An empty slot (`scoutUid: null`), a draft or
 * an old `previous` version never counts, and neither does an event whose published version holds nobody by that uid.
 */
export function assignedEventCodes({ uid, slotsByEvent, teamDocs }: AssignedEventsInput): string[] {
  const codes = new Set<string>();
  for (const [eventCode, slots] of slotsByEvent) {
    if (eventCode && slots.some((s) => s.scoutUid === uid)) codes.add(eventCode);
  }
  for (const doc of teamDocs) {
    if (doc.eventCode && doc.current?.teams.some((row) => row.scoutUids.includes(uid))) codes.add(doc.eventCode);
  }
  return [...codes];
}
