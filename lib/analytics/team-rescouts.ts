"use client";

import { getDocs, query, where } from "@/lib/firebase/metered";
import { useEffect, useState } from "react";
import type { ProgramId } from "@/config/programs/types";
import { db, isFirebaseConfigured } from "@/lib/firebase/client";
import { programCollection, programPath } from "@/lib/firebase/paths";
import { reportFirestoreError } from "@/lib/firestore-errors";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { ACCURACY_VERIFICATION_PATH } from "@/lib/analytics/rescout-flow";
import { isDeletedRescout, toRescout, type Rescout } from "@/lib/analytics/rescouts";

// T-099: the team's re-scout requests, read ONCE (no listener) for the analytics data, so a failed re-scout check can flag and leave out the live entries. The Accuracy
// Verification page keeps its own live subscription (`useAccuracyRescouts`); this copy is remembered per team for a few minutes and dropped when this device writes a
// re-scout, so one analytics visit costs one small query (the team's re-scout requests) and a page change costs none. Each program reads its own collection, and the
// remembered copy is kept per program and team.

const COLLECTION = "accuracyRescouts";
const TTL_MS = 5 * 60 * 1000;

const held = new Map<string, { at: number; task: Promise<Rescout[]> }>();
const heldKey = (program: ProgramId, teamId: string): string => `${program}:${teamId}`;

/** The team's non-deleted re-scouts. A failed read is reported and answers an empty list (no flags), and is not remembered. */
export function loadTeamRescouts(program: ProgramId, teamId: string, now: number = Date.now()): Promise<Rescout[]> {
  const key = heldKey(program, teamId);
  const known = held.get(key);
  if (known && now - known.at < TTL_MS) return known.task;
  const task = getDocs(query(programCollection(db, program, COLLECTION), where("teamId", "==", teamId)))
    .then((snap) => snap.docs.map((d) => toRescout(d.id, d.data())).filter((r) => !isDeletedRescout(r)))
    .catch((error) => {
      reportFirestoreError("team re-scouts read failed", error, programPath(program, COLLECTION));
      if (held.get(key)?.task === task) held.delete(key);
      return [] as Rescout[];
    });
  held.set(key, { at: now, task });
  return task;
}

/** Forget the remembered re-scouts (this device just wrote one, or a test starts clean). */
export function forgetTeamRescouts(program?: ProgramId, teamId?: string): void {
  if (program && teamId) held.delete(heldKey(program, teamId));
  else held.clear();
}

/** The team's re-scouts for the analytics data; empty (and nothing is read) when `enabled` is false, as in a program without Accuracy Verification. */
export function useTeamRescouts(teamId: string | null, enabled: boolean): Rescout[] {
  const program = useProgram();
  const [state, setState] = useState<{ teamId: string; rescouts: Rescout[] } | null>(null);
  useEffect(() => {
    if (!enabled || !teamId || !isFirebaseConfigured()) return;
    let live = true;
    void loadTeamRescouts(program, teamId).then((rescouts) => {
      if (live) setState({ teamId, rescouts });
    });
    return () => {
      live = false;
    };
  }, [program, teamId, enabled]);
  return enabled && teamId && state?.teamId === teamId ? state.rescouts : NONE;
}

const NONE: Rescout[] = [];

/**
 * T-215: the team's re-scouts wherever the program has Accuracy Verification (none, and nothing read, elsewhere or while `wanted` is false). Best Scout and My Scouting
 * pass them to `useScoutStatsSources`, so a failed re-scout's alliance leaves the scouts' accuracy there as it does on Scout Accuracy.
 */
export function useOfferedTeamRescouts(teamId: string | null, wanted: boolean = true): Rescout[] {
  const offered = !useProgramConfig().unavailablePaths.includes(ACCURACY_VERIFICATION_PATH);
  return useTeamRescouts(teamId, wanted && offered);
}
