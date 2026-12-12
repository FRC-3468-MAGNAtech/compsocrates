/**
 * T-333: one match assignment added by hand (match, team number, scout, position), as the old CS's "Add assignment" dialog allowed
 * (git tag `live-before-v2`): it works when the event's match schedule cannot be reached, or is only partly known. Pure; the page
 * writes the result through `addAssignmentSlot` (lib/assignments.ts).
 */
import { SLOT_IDS, type ScheduleSlot, type SlotId } from "@/lib/scheduler/types";
import type { MatchType } from "@/lib/events/types";

export type ManualAssignmentInput = {
  matchType: MatchType;
  matchNumber: number;
  teamNumber: number;
  scoutUid: string;
  slot: SlotId;
};

/** A problem with the typed values, or null when they can be saved. */
export function manualAssignmentProblem(input: { matchNumber: number | null; teamNumber: number | null; scoutUid: string | null }): string | null {
  if (!input.matchNumber || !Number.isInteger(input.matchNumber) || input.matchNumber <= 0) return "Enter the match number.";
  if (!input.teamNumber || !Number.isInteger(input.teamNumber) || input.teamNumber <= 0) return "Enter the team number.";
  if (!input.scoutUid) return "Choose who scouts it.";
  return null;
}

/**
 * The position to start the dialog on: the team's own position when the schedule knows the match, else the first position of that
 * match nobody holds yet (else the first position).
 */
export function suggestedSlot(
  slots: readonly ScheduleSlot[],
  matchType: MatchType,
  matchNumber: number,
  teamNumber: number | null,
  schedule: { red: readonly number[]; blue: readonly number[] } | null
): SlotId {
  if (schedule && teamNumber) {
    const red = schedule.red.indexOf(teamNumber);
    if (red >= 0 && red < SLOT_IDS.length / 2) return `red${red + 1}` as SlotId;
    const blue = schedule.blue.indexOf(teamNumber);
    if (blue >= 0 && blue < SLOT_IDS.length / 2) return `blue${blue + 1}` as SlotId;
  }
  const taken = new Set(slots.filter((s) => s.matchType === matchType && s.matchNumber === matchNumber).map((s) => s.slot));
  return SLOT_IDS.find((id) => !taken.has(id)) ?? SLOT_IDS[0];
}

/**
 * The slots with the manual one added. It replaces the slot at the same match and position, and any slot of the same match and team
 * (one scout per robot per match), so saving the same assignment twice changes nothing.
 */
export function withManualSlot(slots: readonly ScheduleSlot[], input: ManualAssignmentInput): ScheduleSlot[] {
  const sameMatch = (s: ScheduleSlot) => s.matchType === input.matchType && s.matchNumber === input.matchNumber;
  const kept = slots.filter((s) => !(sameMatch(s) && (s.slot === input.slot || s.teamNumber === input.teamNumber)));
  return [...kept, { matchType: input.matchType, matchNumber: input.matchNumber, slot: input.slot, teamNumber: input.teamNumber, scoutUid: input.scoutUid }];
}

/** Assigned-slot count per scout, and whether the counts are within one of each other (the version's summary fields). */
export function slotCounts(slots: readonly ScheduleSlot[]): { counts: Record<string, number>; fair: boolean } {
  const counts: Record<string, number> = {};
  for (const s of slots) if (s.scoutUid) counts[s.scoutUid] = (counts[s.scoutUid] ?? 0) + 1;
  const values = Object.values(counts);
  return { counts, fair: values.length === 0 || Math.max(...values) - Math.min(...values) <= 1 };
}
