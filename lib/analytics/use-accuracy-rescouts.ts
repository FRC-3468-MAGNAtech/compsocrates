"use client";

import { addDoc, deleteDoc, getDoc, onSnapshot, query, updateDoc, where, writeBatch } from "@/lib/firebase/metered";
import { useEffect, useState } from "react";
import type { ProgramId } from "@/config/programs/types";
import { db, isFirebaseConfigured } from "@/lib/firebase/client";
import { programCollection, programDoc, programPath } from "@/lib/firebase/paths";
import { reportFirestoreError } from "@/lib/firestore-errors";
import { useProgram } from "@/lib/program/context";
import { isDeletedRescout, toRescout, type Rescout, type RescoutAlliance, type RescoutPatch } from "@/lib/analytics/rescouts";
import { forgetTeamRescouts } from "@/lib/analytics/team-rescouts";

// `accuracyRescouts` (CS): re-scout requests for high-accuracy matches. The app has no hook for this collection, so it lives here, next to the
// model in rescouts.ts. Reads are the team's own rows (the rule needs `teamId` in the query); soft-deleted rows are left out. Each program has its own collection
// (`programCollection`: the default program's stays at the root, unchanged; the other's is namespaced, T-125), so every function takes the program.

const COLLECTION = "accuracyRescouts";

/** The team's re-scouts, live. `error` is set when the subscription failed (for example the collection's rule is not deployed). */
export function useAccuracyRescouts(teamId: string | null): { rescouts: Rescout[]; loaded: boolean; error: boolean } {
  const program = useProgram();
  const [held, setHeld] = useState<{ teamId: string; rescouts: Rescout[]; error: boolean } | null>(null);

  useEffect(() => {
    if (!teamId || !isFirebaseConfigured()) return;
    return onSnapshot(
      query(programCollection(db, program, COLLECTION), where("teamId", "==", teamId)),
      (snap) => setHeld({ teamId, rescouts: snap.docs.map((d) => toRescout(d.id, d.data())).filter((r) => !isDeletedRescout(r)), error: false }),
      (err) => {
        reportFirestoreError("accuracy rescouts subscription failed", err, programPath(program, COLLECTION));
        setHeld({ teamId, rescouts: [], error: true });
      }
    );
  }, [program, teamId]);

  if (!teamId) return { rescouts: [], loaded: true, error: false };
  return held?.teamId === teamId ? { rescouts: held.rescouts, loaded: true, error: held.error } : { rescouts: [], loaded: false, error: false };
}

export type NewRescout = {
  teamId: string;
  eventKey: string;
  eventName: string;
  matchKey: string;
  matchLabel: string;
  game: string;
  alliance: RescoutAlliance;
  teamNumber: number;
  scoutId: string;
  scoutName: string;
  originalScouts: string[];
  /** T-099 (additive): the live scouts' uids and the live alliance accuracy, for the verification verdict and the credit. */
  originalScoutIds: string[];
  originalAccuracy: number | null;
  /** T-198 (additive): the practice session a practice re-scout verifies; left out for a real-event match. */
  originalSessionId?: string;
};

/** Starts a re-scout request (status `pending`); returns its id, which the Practice Scouting flow submits against. */
export async function createRescout(program: ProgramId, input: NewRescout): Promise<string> {
  const now = Date.now();
  const ref = await addDoc(programCollection(db, program, COLLECTION), { ...input, status: "pending", accuracy: null, criticalFlag: false, createdAt: now, updatedAt: now });
  return ref.id;
}

/** One request by id (one read), for the Practice Scouting re-scout flow; null when it does not exist. */
export async function getRescout(program: ProgramId, id: string): Promise<Rescout | null> {
  const snap = await getDoc(programDoc(db, program, COLLECTION, id));
  return snap.exists() ? toRescout(snap.id, snap.data()) : null;
}

/**
 * Submits a whole-alliance re-scout in one batch: the anchor request is updated with its submit patch and each other robot's request is written (set, so a second
 * try rewrites it, never copies it). All or nothing, so a failed write leaves the alliance as it was and the scout can finish again.
 */
export async function submitRescoutAlliance(program: ProgramId, anchorId: string, anchorPatch: Record<string, unknown>, others: readonly { id: string; data: Record<string, unknown> }[]): Promise<void> {
  const batch = writeBatch(db);
  batch.update(programDoc(db, program, COLLECTION, anchorId), anchorPatch);
  for (const other of others) batch.set(programDoc(db, program, COLLECTION, other.id), other.data);
  await batch.commit();
  forgetTeamRescouts(); // the analytics copy of the re-scouts is read again on the next visit
}

/** Deletes a re-scout; when the rules refuse the delete it is marked `deleted` instead (CS's fallback), which readers skip. */
export async function deleteRescout(program: ProgramId, id: string): Promise<void> {
  forgetTeamRescouts();
  try {
    await deleteDoc(programDoc(db, program, COLLECTION, id));
  } catch (error) {
    reportFirestoreError("accuracy rescout delete failed, marking it deleted", error, programPath(program, COLLECTION));
    await updateDoc(programDoc(db, program, COLLECTION, id), { status: "deleted", deletedAt: Date.now() });
  }
}

/** The derived values CS writes back onto re-scout rows (see `planRescoutUpdates`). Failures are reported, never thrown: the page works without them. */
export async function applyRescoutPatches(program: ProgramId, patches: readonly RescoutPatch[]): Promise<void> {
  await Promise.allSettled(
    patches.map((p) =>
      updateDoc(programDoc(db, program, COLLECTION, p.id), { ...p.patch }).catch((error) => {
        reportFirestoreError("accuracy rescout update failed", error, programPath(program, COLLECTION));
      })
    )
  );
}
