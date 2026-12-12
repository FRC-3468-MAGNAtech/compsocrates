/**
 * T-333 / T-334 / T-336: a match's assignments set by hand, the whole match at once (every position's team, scout and, for a game that splits
 * alliance objectives, the scout's role), as the old CS allowed (git tag `live-before-v2`). It works when the event's match schedule cannot be
 * reached, or is only partly known. Pure; the page writes the result through `saveMatchAssignments` (lib/assignments.ts).
 */
import type { MatchType } from "@/lib/events/types";
import type { ScheduleSlot, SlotId } from "@/lib/scheduler/types";

/** One position of the match as the dialog edits it. A row with a team and a scout becomes an assignment; anything less is left out. */
export type ManualRow = { slot: SlotId; teamNumber: number | null; scoutUid: string | null; role: string | null };

export type ManualMatchInput = { matchType: MatchType; matchNumber: number; rows: ManualRow[] };

const label = (slot: string) => `${slot.startsWith("red") ? "Red" : "Blue"} ${slot.replace(/^\D+/, "")}`;

/** A problem with the typed values, or null when they can be saved. Saving a match with no robot filled in clears its assignments. */
export function manualMatchProblem(input: { matchNumber: number | null; rows: readonly ManualRow[] }): string | null {
  if (!input.matchNumber || !Number.isInteger(input.matchNumber) || input.matchNumber <= 0) return "Enter the match number.";
  const seen = new Set<number>();
  for (const r of input.rows) {
    if (r.scoutUid && !r.teamNumber) return `${label(r.slot)}: enter the team number.`;
    if (r.teamNumber) {
      if (seen.has(r.teamNumber)) return `Team ${r.teamNumber} is in two positions.`;
      seen.add(r.teamNumber);
    }
  }
  return null;
}

/** The match's slots the rows make: one per row with both a team and a scout (the role only when set). */
export function manualMatchSlots(input: ManualMatchInput): ScheduleSlot[] {
  return input.rows
    .filter((r) => r.teamNumber && r.scoutUid)
    .map((r) => ({ matchType: input.matchType, matchNumber: input.matchNumber, slot: r.slot, teamNumber: r.teamNumber!, scoutUid: r.scoutUid, ...(r.role ? { role: r.role } : {}) }));
}

/** The slots with this match's assignments replaced by the rows' (other matches untouched). Saving the same rows twice changes nothing. */
export function withManualMatch(slots: readonly ScheduleSlot[], input: ManualMatchInput): ScheduleSlot[] {
  const other = slots.filter((s) => !(s.matchType === input.matchType && s.matchNumber === input.matchNumber));
  return [...other, ...manualMatchSlots(input)];
}

/**
 * The rows to start the dialog with for a match: what is assigned already (team, scout, role), else the schedule's team for that position, else empty.
 * `slotIds` are the program's positions (two per alliance on a two-robot program).
 */
export function manualRowsFor(
  slots: readonly ScheduleSlot[],
  matchType: MatchType,
  matchNumber: number | null,
  schedule: { red: readonly number[]; blue: readonly number[] } | null,
  slotIds: readonly SlotId[]
): ManualRow[] {
  const assigned = matchNumber ? slots.filter((s) => s.matchType === matchType && s.matchNumber === matchNumber) : [];
  return slotIds.map((slot) => {
    const have = assigned.find((s) => s.slot === slot);
    if (have) return { slot, teamNumber: have.teamNumber, scoutUid: have.scoutUid, role: have.role ?? null };
    const side = slot.startsWith("red") ? schedule?.red : schedule?.blue;
    const team = side?.[Number(slot.replace(/^\D+/, "")) - 1] ?? null;
    return { slot, teamNumber: team, scoutUid: null, role: null };
  });
}

/** T-346: what was typed in the dialog, per position and field (an explicit `null` is a field cleared on purpose). */
export type ManualRowEdits = Partial<Record<SlotId, Partial<Omit<ManualRow, "slot">>>>;

/**
 * The rows the dialog shows: the match's starting rows (`manualRowsFor`) with the typed fields on top. The edits are kept when the match type or number
 * changes, so a draft typed before the number was set is not lost; a field never typed follows the match picked (its schedule or assigned teams).
 */
export function withRowEdits(base: readonly ManualRow[], edits: ManualRowEdits): ManualRow[] {
  return base.map((r) => ({ ...r, ...edits[r.slot] }));
}

/** Assigned-slot count per scout, and whether the counts are within one of each other (the version's summary fields). */
export function slotCounts(slots: readonly ScheduleSlot[]): { counts: Record<string, number>; fair: boolean } {
  const counts: Record<string, number> = {};
  for (const s of slots) if (s.scoutUid) counts[s.scoutUid] = (counts[s.scoutUid] ?? 0) + 1;
  const values = Object.values(counts);
  return { counts, fair: values.length === 0 || Math.max(...values) - Math.min(...values) <= 1 };
}
