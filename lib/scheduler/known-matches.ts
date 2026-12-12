/**
 * T-337 / T-340: what the assignments know about a match. A match assigned by hand (Assignments > "Assign a match") names each position's team,
 * so the match and its teams are known even when the event's schedule cannot be reached or does not have the match yet. These helpers lay that
 * over the schedule: the schedule's own teams win, a match or an alliance the schedule lacks is filled from the assignments. Nothing is stored. Pure.
 */
import { slotAlliance, slotIndex } from "@/config/alliance";
import type { EventMatch, MatchType } from "@/lib/events/types";
import type { MatchInput, ScheduleSlot } from "@/lib/scheduler/types";

export type KnownTeams = { red: number[]; blue: number[] };

const byPosition = (a: ScheduleSlot, b: ScheduleSlot) => slotIndex(a.slot) - slotIndex(b.slot);

/** The teams the assignments name for one match, each alliance in position order (a position nobody filled is left out). Null when no assignment is for that match. */
export function knownTeamsFor(slots: readonly ScheduleSlot[], matchType: MatchType, matchNumber: number): KnownTeams | null {
  const mine = slots.filter((s) => s.matchType === matchType && s.matchNumber === matchNumber);
  if (mine.length === 0) return null;
  const side = (color: "red" | "blue") => [...new Set(mine.filter((s) => slotAlliance(s.slot) === color).sort(byPosition).map((s) => s.teamNumber))];
  return { red: side("red"), blue: side("blue") };
}

/** A match made from the assignments alone (no official data: not played, no scores; downstream code treats it like a match entered by hand). */
export function assignedEventMatch(matchType: MatchType, matchNumber: number, teams: KnownTeams | null): EventMatch {
  return {
    id: `${matchType}-assignment-${matchNumber}`,
    matchNumber,
    type: matchType,
    description: null,
    series: null,
    played: false,
    redTeams: teams?.red ?? [],
    blueTeams: teams?.blue ?? [],
    redScore: null,
    blueScore: null,
    redPenaltyPoints: null,
    bluePenaltyPoints: null,
    startTime: null,
  };
}

/** The match with any alliance it has no teams for filled from the assignments (a match whose teams are known is returned unchanged). */
export function withKnownTeams(match: EventMatch, slots: readonly ScheduleSlot[]): EventMatch {
  if (match.redTeams.length > 0 && match.blueTeams.length > 0) return match;
  const known = knownTeamsFor(slots, match.type, match.matchNumber);
  if (!known) return match;
  return { ...match, redTeams: match.redTeams.length > 0 ? match.redTeams : known.red, blueTeams: match.blueTeams.length > 0 ? match.blueTeams : known.blue };
}

const matchNumbersOf = (slots: readonly ScheduleSlot[], matchType: MatchType) => [...new Set(slots.filter((s) => s.matchType === matchType).map((s) => s.matchNumber))];

/** One match type's schedule with what the assignments know laid over it: missing teams filled in, and every assigned match the schedule lacks added, by match number. */
export function withAssignedMatches(schedule: readonly EventMatch[], slots: readonly ScheduleSlot[], matchType: MatchType): EventMatch[] {
  const have = new Set(schedule.map((m) => m.matchNumber));
  const added = matchNumbersOf(slots, matchType)
    .filter((n) => !have.has(n))
    .map((n) => assignedEventMatch(matchType, n, knownTeamsFor(slots, matchType, n)));
  return [...schedule.map((m) => withKnownTeams(m, slots)), ...added].sort((a, b) => a.matchNumber - b.matchNumber);
}

/** The scheduler's matches plus every assigned match they lack (its known teams), so a Randomize keeps the matches assigned by hand. */
export function withAssignedInputs(matches: readonly MatchInput[], slots: readonly ScheduleSlot[]): MatchInput[] {
  const have = new Set(matches.map((m) => `${m.matchType}|${m.matchNumber}`));
  const added: MatchInput[] = [];
  for (const s of slots) {
    const key = `${s.matchType}|${s.matchNumber}`;
    if (have.has(key)) continue;
    have.add(key);
    const known = knownTeamsFor(slots, s.matchType, s.matchNumber)!;
    added.push({ matchType: s.matchType, matchNumber: s.matchNumber, red: known.red.length > 0 ? known.red : null, blue: known.blue.length > 0 ? known.blue : null });
  }
  return [...matches, ...added];
}
