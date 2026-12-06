"use client";

import { collection, getDocs, query, where } from "@/lib/firebase/metered";
import { useEffect, useState } from "react";
import { db, isFirebaseConfigured } from "@/lib/firebase/client";
import { reportFirestoreError } from "@/lib/firestore-errors";
import { isDeletedRescout, toRescout, type Rescout } from "@/lib/analytics/rescouts";

// T-099: the team's re-scout requests, read ONCE (no listener) for the analytics data, so a failed re-scout check can flag and leave out the live entries. The Accuracy
// Verification page keeps its own live subscription (`useAccuracyRescouts`); this copy is remembered per team for a few minutes and dropped when this device writes a
// re-scout, so one analytics visit costs one small query (the team's re-scout requests) and a page change costs none.

const COLLECTION = "accuracyRescouts";
const TTL_MS = 5 * 60 * 1000;

const held = new Map<string, { at: number; task: Promise<Rescout[]> }>();

/** The team's non-deleted re-scouts. A failed read is reported and answers an empty list (no flags), and is not remembered. */
export function loadTeamRescouts(teamId: string, now: number = Date.now()): Promise<Rescout[]> {
  const known = held.get(teamId);
  if (known && now - known.at < TTL_MS) return known.task;
  const task = getDocs(query(collection(db, COLLECTION), where("teamId", "==", teamId)))
    .then((snap) => snap.docs.map((d) => toRescout(d.id, d.data())).filter((r) => !isDeletedRescout(r)))
    .catch((error) => {
      reportFirestoreError("team re-scouts read failed", error, COLLECTION);
      if (held.get(teamId)?.task === task) held.delete(teamId);
      return [] as Rescout[];
    });
  held.set(teamId, { at: now, task });
  return task;
}

/** Forget the remembered re-scouts (this device just wrote one, or a test starts clean). */
export function forgetTeamRescouts(teamId?: string): void {
  if (teamId) held.delete(teamId);
  else held.clear();
}

/** The team's re-scouts for the analytics data; empty (and nothing is read) when `enabled` is false, as in a program without Accuracy Verification. */
export function useTeamRescouts(teamId: string | null, enabled: boolean): Rescout[] {
  const [state, setState] = useState<{ teamId: string; rescouts: Rescout[] } | null>(null);
  useEffect(() => {
    if (!enabled || !teamId || !isFirebaseConfigured()) return;
    let live = true;
    void loadTeamRescouts(teamId).then((rescouts) => {
      if (live) setState({ teamId, rescouts });
    });
    return () => {
      live = false;
    };
  }, [teamId, enabled]);
  return enabled && teamId && state?.teamId === teamId ? state.rescouts : NONE;
}

const NONE: Rescout[] = [];
