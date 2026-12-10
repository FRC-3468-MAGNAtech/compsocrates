"use client";

import { collection, onSnapshot, query, where, type Query } from "@/lib/firebase/metered";
import { useEffect, useMemo, useState } from "react";
import { normalizeEventKey } from "@/config/event";
import { CS_MATCH_ASSIGNMENTS, CS_PIT_ASSIGNMENTS, CS_TEAM_ASSIGNMENTS, csTeamRowsToDocs, eventKeyVariants, planAssignmentWrite, teamsToCsRows, type CsAssignmentRow } from "@/data/cs/assignments";
import { commitPlan, eventRowsQuery, fetchMemberNames, fetchRows } from "@/lib/assignment-io";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase/client";
import { reportFirestoreError } from "@/lib/firestore-errors";
import { useProgramConfig } from "@/lib/program/context";
import { DEFAULT_PROGRAM, type ProgramId } from "@/config/programs/types";
import { programData, useProgramData } from "@/lib/program/data";
import type { FormEntryType } from "@/lib/form-entries-model";
import { assignedTeamCounts, type TeamAssignKind, type TeamAssignmentsDoc, type TeamAssignVersion } from "@/lib/team-assignments/model";
import { sharedSubscription } from "@/lib/shared-subscription";

// D1: persistence for the Pit Scouting and Team Strategy assignments, in CS's collections (data/cs/assignments.ts):
//   pit            -> pitAssignments   (one doc per team x scout)
//   teamStrategy   -> teamAssignments  (same shape) AND a mirror in matchAssignments (assignmentType "team", matchKey "team"),
//                     which is what CS's scouts read; CS itself falls back to the mirror alone when the primary write is denied.
// CS has no version history, so the app's one level of undo lives in memory for the tab that published (`previousRows`).

export const teamAssignmentDocId = (teamId: string, eventCode: string, kind: TeamAssignKind): string => `${teamId}_${eventCode}_${kind}`;

type KindRows = { primary: CsAssignmentRow[]; mirror: CsAssignmentRow[] };
const previousRows = new Map<string, KindRows>();

function mirrorQuery(teamId: string, eventCode?: string): Query {
  const base = [where("teamId", "==", teamId), where("assignmentType", "==", "team")];
  return query(collection(db, CS_MATCH_ASSIGNMENTS), ...(eventCode ? [...base, where("eventKey", "in", eventKeyVariants(eventCode))] : base));
}

const toRows = (docs: { id: string; data: () => Record<string, unknown> }[]): CsAssignmentRow[] => docs.map((d) => ({ id: d.id, data: d.data() }));

type TeamRows = { pit: CsAssignmentRow[]; team: CsAssignmentRow[]; mirror: CsAssignmentRow[]; answered: readonly string[] };
type Held = TeamRows & { teamId: string };

/**
 * T-240 (c): the three team-scoped listeners (pit, team, and the team-strategy mirror), opened once per tab and team and shared by every `useTeamAssignmentDocs`
 * (the shell's watcher, Recap, the profile, achievements, Scout Status, the dashboard and the forms each mounted their own). Each listener's answer replaces its
 * part; a listener the rules deny answers with no rows, which counts as answered.
 */
const teamRows = sharedSubscription<TeamRows>((teamId, emit) => {
  let rows: TeamRows = { pit: [], team: [], mirror: [], answered: [] };
  const apply = (key: "pit" | "team" | "mirror", next: CsAssignmentRow[]) => {
    rows = { ...rows, [key]: next, answered: rows.answered.includes(key) ? rows.answered : [...rows.answered, key] };
    emit(rows);
  };
  const listen = (q: Query, key: "pit" | "team" | "mirror", label: string) =>
    onSnapshot(
      q,
      (snap) => apply(key, toRows(snap.docs)),
      (err) => {
        reportFirestoreError("team assignments subscription failed", err, label);
        apply(key, []);
      }
    );
  const stops = [
    listen(query(collection(db, CS_PIT_ASSIGNMENTS), where("teamId", "==", teamId)), "pit", `${CS_PIT_ASSIGNMENTS} where teamId == ${teamId}`),
    listen(query(collection(db, CS_TEAM_ASSIGNMENTS), where("teamId", "==", teamId)), "team", `${CS_TEAM_ASSIGNMENTS} where teamId == ${teamId}`),
    listen(mirrorQuery(teamId), "mirror", `${CS_MATCH_ASSIGNMENTS} team mirror where teamId == ${teamId}`),
  ];
  return () => stops.forEach((stop) => stop());
});

/**
 * Every Pit Scouting / Team Strategy assignment doc of the team, live: all events and both kinds (the notification, dashboard, form
 * and Scout Status all want several). Three team-scoped queries (pit, team, and the team-strategy mirror) merged into the app's docs.
 */
export function useTeamAssignmentDocs(teamId: string | null): { docs: TeamAssignmentsDoc[]; loaded: boolean } {
  // A program that has not connected assignments has none: this hook reads the default program's collections only (never another program's).
  const { assignments: connected } = useProgramConfig().connection.features;
  // A namespaced program keeps these in one collection beside the match assignments and reads them through its data port.
  const data = useProgramData();
  const [ported, setPorted] = useState<{ teamId: string; docs: TeamAssignmentsDoc[] } | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  useEffect(() => {
    if (!data || !connected || !teamId || !isFirebaseConfigured()) return;
    return data.teamAssignments.subscribeTeam(
      teamId,
      (docs) => setPorted({ teamId, docs }),
      () => setPorted({ teamId, docs: [] }) // already reported by the port
    );
  }, [data, connected, teamId]);
  useEffect(() => {
    if (data || !connected || !teamId || !isFirebaseConfigured()) return;
    return teamRows.subscribe(teamId, (rows) => setHeld({ ...rows, teamId }));
  }, [data, connected, teamId]);

  const current = teamId && held?.teamId === teamId ? held : null;
  const docs = useMemo(() => {
    if (!teamId || !current) return [];
    const pit = csTeamRowsToDocs("pit", current.pit, teamId);
    const strategy = csTeamRowsToDocs("teamStrategy", [...current.team, ...current.mirror], teamId);
    return [...pit, ...strategy].map((d) => {
      const prev = previousRows.get(teamAssignmentDocId(teamId, d.eventCode, d.kind));
      if (!prev) return d;
      const rows = d.kind === "pit" ? prev.primary : [...prev.primary, ...prev.mirror];
      return { ...d, previous: csTeamRowsToDocs(d.kind, rows, teamId).find((p) => p.eventCode === d.eventCode)?.current ?? null };
    });
  }, [teamId, current]);
  if (!connected || !teamId || !isFirebaseConfigured()) return { docs: [], loaded: true };
  if (data) return ported?.teamId === teamId ? { docs: ported.docs, loaded: true } : { docs: [], loaded: false };
  // Loaded once each of the three listeners has answered (a listener the rules deny answers with an error, which counts).
  return { docs, loaded: (current?.answered.length ?? 0) >= 3 };
}

/** One event's doc of one kind, from the shared subscription's list. */
export const findTeamAssignments = (docs: readonly TeamAssignmentsDoc[], eventCode: string | null, kind: TeamAssignKind): TeamAssignmentsDoc | null => docs.find((d) => d.eventCode === eventCode && d.kind === kind) ?? null;

/** Teams per scout (the Scout Status target prefill), added up over the given events. Null when no event has a published version for this kind. */
export function useAssignedTeamCounts(teamId: string | null, eventCodes: readonly string[], kind: TeamAssignKind): ReadonlyMap<string, number> | null {
  const { docs } = useTeamAssignmentDocs(teamId);
  return useMemo(() => assignedTeamCounts(docs, eventCodes, kind), [docs, eventCodes, kind]);
}

async function loadKindRows(teamId: string, eventCode: string, kind: TeamAssignKind): Promise<KindRows> {
  if (kind === "pit") return { primary: await fetchRows(eventRowsQuery(CS_PIT_ASSIGNMENTS, teamId, eventCode)), mirror: [] };
  const none = [] as CsAssignmentRow[];
  const [primary, mirror] = await Promise.all([fetchRows(eventRowsQuery(CS_TEAM_ASSIGNMENTS, teamId, eventCode)).catch(() => none), fetchRows(mirrorQuery(teamId, eventCode)).catch(() => none)]);
  return { primary, mirror };
}

function isPermissionError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error ?? "")).toLowerCase();
  return message.includes("permission") || message.includes("insufficient");
}

/** Writes rows so the stored state equals `teams` (plans against what exists; unchanged rows keep their documents). */
async function writeKind(teamId: string, eventCode: string, kind: TeamAssignKind, teams: TeamAssignVersion["teams"], actorUid: string, existing: KindRows): Promise<void> {
  const scoutNames = await fetchMemberNames(teamId);
  const ctx = { teamId, eventKey: normalizeEventKey(eventCode), actorUid, now: Date.now(), scoutNames };
  const primaryName = kind === "pit" ? CS_PIT_ASSIGNMENTS : CS_TEAM_ASSIGNMENTS;
  try {
    await commitPlan(primaryName, planAssignmentWrite(existing.primary, teamsToCsRows(teams, ctx)));
  } catch (error) {
    // CS's own fallback: a team-strategy write the rules deny still lands in the matchAssignments mirror.
    if (kind === "pit" || !isPermissionError(error)) throw error;
  }
  if (kind === "teamStrategy") await commitPlan(CS_MATCH_ASSIGNMENTS, planAssignmentWrite(existing.mirror, teamsToCsRows(teams, ctx, true)));
}

/**
 * Publishes a version: one CS doc per team x scout replaces what exists for the event and kind (a row for the same team and
 * scout keeps its document). The rows as they were are kept in memory as `previous` (one level of undo). `existing` is accepted for
 * call-site compatibility; the stored rows are read here instead.
 */
export async function publishTeamAssignments(teamId: string, eventCode: string, kind: TeamAssignKind, version: TeamAssignVersion, existing: TeamAssignmentsDoc | null, program: ProgramId = DEFAULT_PROGRAM): Promise<void> {
  const data = programData(program);
  if (data) return data.teamAssignments.publish(teamId, eventCode, kind, version, existing);
  void existing;
  const rows = await loadKindRows(teamId, eventCode, kind);
  previousRows.set(teamAssignmentDocId(teamId, eventCode, kind), rows);
  await writeKind(teamId, eventCode, kind, version.teams, version.generatedBy || auth?.currentUser?.uid || "", rows);
}

/** Restores the rows from before this tab's last publish (a single level of undo, lost on reload: CS keeps no history). */
export async function undoTeamAssignments(teamId: string, eventCode: string, kind: TeamAssignKind, existing: TeamAssignmentsDoc, program: ProgramId = DEFAULT_PROGRAM): Promise<void> {
  const data = programData(program);
  if (data) return data.teamAssignments.undo(teamId, eventCode, kind, existing);
  const id = teamAssignmentDocId(teamId, eventCode, kind);
  if (!previousRows.get(id) || !existing.previous) return;
  const now = await loadKindRows(teamId, eventCode, kind);
  await writeKind(teamId, eventCode, kind, existing.previous.teams, existing.previous.generatedBy || auth?.currentUser?.uid || "", now);
  previousRows.delete(id);
}

/** The form entry type each kind is done with. */
export const KIND_FORM_TYPE: Record<TeamAssignKind, FormEntryType> = { pit: "pit-scout", teamStrategy: "team-strategy" };
