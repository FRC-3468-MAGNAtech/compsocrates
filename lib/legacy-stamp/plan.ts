/**
 * T-277: which old scouting rows (saved with an empty `teamId`) get their team written onto them. The rows each team "owns" are found by the same rule the app
 * uses every day to show them (`legacyEntryRows` in lib/server/snapshot-datasets.ts: the team's roster `scoutId` / `scoutName`); this file only decides from
 * those finds. A row found for exactly ONE team is stamped with it; a row found for two or more teams (a shared name, a person who changed teams) is left as
 * it is and listed, because the app shows it to each of those teams today and stamping would take it away from the others.
 */

export type FoundRow = { id: string; data: Record<string, unknown> };
export type StampStep = { id: string; teamId: string };
export type AmbiguousRow = { id: string; teamIds: string[]; scoutName: string; scoutId: string; eventKey: string; matchId: string };
export type StampPlan = { stamp: StampStep[]; ambiguous: AmbiguousRow[] };

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : v === undefined || v === null ? "" : String(v).trim());

/** True when the row names no team: the app's own test (missing, null or blank). */
export function isUnstamped(data: Record<string, unknown>): boolean {
  return text(data.teamId) === "";
}

/** `found` maps each team id to the rows the app finds for it. Rows already stamped (by the app since the read) are ignored. Output is sorted by row id. */
export function planLegacyStamp(found: ReadonlyMap<string, readonly FoundRow[]>): StampPlan {
  const teamsByRow = new Map<string, { teams: Set<string>; data: Record<string, unknown> }>();
  for (const [teamId, rows] of found) {
    if (text(teamId) === "") continue;
    for (const row of rows) {
      if (!isUnstamped(row.data)) continue;
      const slot = teamsByRow.get(row.id) ?? { teams: new Set<string>(), data: row.data };
      slot.teams.add(teamId);
      teamsByRow.set(row.id, slot);
    }
  }
  const stamp: StampStep[] = [];
  const ambiguous: AmbiguousRow[] = [];
  for (const [id, { teams, data }] of [...teamsByRow].sort(([a], [b]) => a.localeCompare(b))) {
    const teamIds = [...teams].sort();
    if (teamIds.length === 1) stamp.push({ id, teamId: teamIds[0] });
    else ambiguous.push({ id, teamIds, scoutName: text(data.scoutName), scoutId: text(data.scoutId), eventKey: text(data.eventKey), matchId: text(data.matchId) });
  }
  return { stamp, ambiguous };
}

/** Per-team counts for the dry-run report. */
export function stampCounts(plan: StampPlan): Map<string, number> {
  const counts = new Map<string, number>();
  for (const s of plan.stamp) counts.set(s.teamId, (counts.get(s.teamId) ?? 0) + 1);
  return counts;
}
