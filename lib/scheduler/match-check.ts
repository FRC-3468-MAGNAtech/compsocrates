/**
 * T-348: a backup check that the Match Scout Form is on the right match and robot, because matches were being misassigned. The picked robot is
 * checked against the match's teams (the Match List's own teams; for a match the Match List lacks, or a match typed in, the teams its assignments
 * name, T-337), and the scout against the assignments for that match. Each problem is one plain sentence; an empty list means nothing to check
 * or nothing wrong. Pure.
 */
import { formatMatch } from "@/lib/analytics/game-schema";
import type { EventMatch } from "@/lib/events/types";
import { knownTeamsFor } from "@/lib/scheduler/known-matches";
import type { ScheduleSlot } from "@/lib/scheduler/types";

/** A match the picker made without the Match List: typed in ("Enter manually") or made from the assignments alone. */
const isOffList = (match: Pick<EventMatch, "id">) => match.id.includes("-manual-") || match.id.includes("-assignment-");

export function checkMatchPick(input: { match: EventMatch; teamNumber: number; slots: readonly ScheduleSlot[]; uid: string | null }): string[] {
  const { match, teamNumber, slots, uid } = input;
  const problems: string[] = [];
  const label = formatMatch({ matchType: match.type, matchNumber: match.matchNumber });

  // 1. The robot: from the Match List's teams, else from the assignments
  const listTeams = isOffList(match) ? [] : [...match.redTeams, ...match.blueTeams];
  if (listTeams.length > 0) {
    if (!listTeams.includes(teamNumber)) problems.push(`Team ${teamNumber} is not in ${label} on the Match List.`);
  } else {
    const known = knownTeamsFor(slots, match.type, match.matchNumber);
    const assignedTeams = known ? [...known.red, ...known.blue] : [];
    if (assignedTeams.length > 0 && !assignedTeams.includes(teamNumber)) problems.push(`Team ${teamNumber} is not in ${label} in the assignments.`);
  }

  // 2. The scout: the assignments for this match
  if (uid) {
    const inMatch = slots.filter((s) => s.matchType === match.type && s.matchNumber === match.matchNumber);
    const mine = inMatch.filter((s) => s.scoutUid === uid);
    if (mine.length > 0 && !mine.some((s) => s.teamNumber === teamNumber)) {
      const teams = [...new Set(mine.map((s) => s.teamNumber))].join(" or ");
      problems.push(`You are assigned Team ${teams} in ${label}, not Team ${teamNumber}.`);
    } else if (mine.length === 0 && inMatch.some((s) => s.teamNumber === teamNumber && s.scoutUid !== null)) {
      problems.push(`Team ${teamNumber} in ${label} is assigned to another scout.`);
    }
  }
  return problems;
}
