"use client";

import { addDoc, deleteDoc, getDocs, onSnapshot, query, runTransaction, where, writeBatch } from "@/lib/firebase/metered";
import { useEffect, useMemo, useState } from "react";
import { db, isFirebaseConfigured } from "@/lib/firebase/client";
import { programCollection, programDoc, programPath } from "@/lib/firebase/paths";
import type { ProgramId } from "@/config/programs/types";
import { reportFirestoreError } from "@/lib/firestore-errors";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import {
  buildSubInRequest,
  cancelPatch,
  checkCanClaim,
  checkCanRequest,
  claimPatch,
  parseSubInRequest,
  SUB_IN_COLLECTION,
  type SubInActor,
  type SubInRequest,
  type SubInTarget,
} from "@/lib/sub-ins/model";

// D7: `subInRequests/{id}` (each program's own collection through `programCollection`: the root program's stays at the root, unchanged; the other's is
// namespaced, T-007), team-scoped. Everyone on the team reads (one team-scoped query: realtime, replacing CS's 20 s poll); any member creates for
// themselves; the requester cancels; any other member claims; a team admin deletes (firestore.rules).

/** The team's sub-in requests, live, all events and statuses (the model decides what is visible). */
export function useSubInRequests(teamId: string | null): { requests: SubInRequest[]; loaded: boolean } {
  // A program that has not connected sub-ins has none and reads nothing; a connected one reads its own program's collection.
  const program = useProgram();
  const { subIns: connected } = useProgramConfig().connection.features;
  const [held, setHeld] = useState<{ teamId: string; requests: SubInRequest[] } | null>(null);
  useEffect(() => {
    if (!connected || !teamId || !isFirebaseConfigured()) return;
    return onSnapshot(
      query(programCollection(db, program, SUB_IN_COLLECTION), where("teamId", "==", teamId)),
      (snap) => setHeld({ teamId, requests: snap.docs.map((d) => parseSubInRequest(d.id, d.data())) }),
      (err) => {
        reportFirestoreError("sub-in requests subscription failed", err, `${programPath(program, SUB_IN_COLLECTION)} where teamId == ${teamId}`);
        setHeld({ teamId, requests: [] });
      }
    );
  }, [connected, program, teamId]);
  return useMemo(() => {
    if (!connected || !teamId || !isFirebaseConfigured()) return { requests: [], loaded: true };
    return held?.teamId === teamId ? { requests: held.requests, loaded: true } : { requests: [], loaded: false };
  }, [connected, teamId, held]);
}

/**
 * T-370 / T-372: the team's sub-in requests read ONCE (no listener: Scout Status is an analytics view and must not add a realtime listener; it
 * reads again when the page is opened again). `failed` is set when the read failed (already reported); the page then shows no sub-ins.
 */
export function useSubInRequestsOnce(teamId: string | null): { requests: SubInRequest[]; loaded: boolean; failed: boolean } {
  const program = useProgram();
  const { subIns: connected } = useProgramConfig().connection.features;
  const [held, setHeld] = useState<{ key: string; requests: SubInRequest[]; failed: boolean } | null>(null);
  const key = `${program}:${teamId ?? ""}`;
  useEffect(() => {
    if (!connected || !teamId || !isFirebaseConfigured()) return;
    let cancelled = false;
    getDocs(query(programCollection(db, program, SUB_IN_COLLECTION), where("teamId", "==", teamId))).then(
      (snap) => {
        if (!cancelled) setHeld({ key, requests: snap.docs.map((d) => parseSubInRequest(d.id, d.data())), failed: false });
      },
      (err) => {
        reportFirestoreError("sub-in requests read failed", err, `${programPath(program, SUB_IN_COLLECTION)} where teamId == ${teamId}`);
        if (!cancelled) setHeld({ key, requests: [], failed: true });
      }
    );
    return () => {
      cancelled = true;
    };
  }, [connected, program, teamId, key]);
  if (!connected || !teamId || !isFirebaseConfigured()) return { requests: [], loaded: true, failed: false };
  return held?.key === key ? { requests: held.requests, loaded: true, failed: held.failed } : { requests: [], loaded: false, failed: false };
}

export type SubInResult = { ok: true } | { ok: false; reason: string };

const failure = (error: unknown, fallback: string): { ok: false; reason: string } => ({ ok: false, reason: error instanceof Error && error.message ? error.message : fallback });

/** Requests cover for one match. Refused (not written) when one already stands for that robot in that match. */
export async function requestSubIn(input: { program: ProgramId; teamId: string; eventKey: string; actor: SubInActor; target: SubInTarget; existing: readonly SubInRequest[] }): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const now = Date.now();
  const check = checkCanRequest(input.existing, input.eventKey, input.target, now);
  if (!check.ok) return check;
  try {
    const ref = await addDoc(programCollection(db, input.program, SUB_IN_COLLECTION), buildSubInRequest({ teamId: input.teamId, eventKey: input.eventKey, actor: input.actor, target: input.target, now }));
    return { ok: true, id: ref.id };
  } catch (error) {
    reportFirestoreError("sub-in request failed", error, programPath(input.program, SUB_IN_COLLECTION));
    return failure(error, "Could not submit the sub-in request.");
  }
}

/** T-371: asks the server to tell teammates, by push notification, about requests just made (one call per request or range). Best effort: a failure only means no push. */
export function notifySubIns(program: ProgramId, requestIds: readonly string[]): void {
  if (requestIds.length === 0) return;
  fetch("/api/sub-ins/notify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ program, requestIds }) }).catch(() => {});
}

/** Takes a request. A transaction re-reads it, so two scouts tapping Take at once cannot both win. */
export async function claimSubIn(program: ProgramId, requestId: string, actor: SubInActor): Promise<SubInResult> {
  const ref = programDoc(db, program, SUB_IN_COLLECTION, requestId);
  try {
    return await runTransaction(db, async (tx): Promise<SubInResult> => {
      const snap = await tx.get(ref);
      if (!snap.exists()) return { ok: false, reason: "This request is gone." };
      const check = checkCanClaim(parseSubInRequest(snap.id, snap.data()), actor, Date.now());
      if (!check.ok) return check;
      tx.update(ref, claimPatch(actor, Date.now()));
      return { ok: true };
    });
  } catch (error) {
    reportFirestoreError("sub-in claim failed", error, `${programPath(program, SUB_IN_COLLECTION)}/${requestId}`);
    return failure(error, "Could not take the sub-in.");
  }
}

/** The requester withdraws an open request (CS "Delete Request"). The doc stays as `cancelled` so the requester needs no delete right. */
export async function cancelSubIn(program: ProgramId, requestId: string): Promise<SubInResult> {
  try {
    await runTransaction(db, async (tx) => {
      const ref = programDoc(db, program, SUB_IN_COLLECTION, requestId);
      const snap = await tx.get(ref);
      if (snap.exists() && snap.data().status === "open") tx.update(ref, cancelPatch());
    });
    return { ok: true };
  } catch (error) {
    reportFirestoreError("sub-in cancel failed", error, `${programPath(program, SUB_IN_COLLECTION)}/${requestId}`);
    return failure(error, "Could not cancel the request.");
  }
}

/** A team admin deletes one request for good. */
export async function deleteSubIn(program: ProgramId, requestId: string): Promise<SubInResult> {
  try {
    await deleteDoc(programDoc(db, program, SUB_IN_COLLECTION, requestId));
    return { ok: true };
  } catch (error) {
    reportFirestoreError("sub-in delete failed", error, `${programPath(program, SUB_IN_COLLECTION)}/${requestId}`);
    return failure(error, "Could not delete the request.");
  }
}

/** CS "Clear All" (team admin): deletes every request of the team, in batches of 400. */
export async function clearAllSubIns(program: ProgramId, requests: readonly SubInRequest[]): Promise<SubInResult> {
  try {
    for (let i = 0; i < requests.length; i += 400) {
      const batch = writeBatch(db);
      for (const r of requests.slice(i, i + 400)) batch.delete(programDoc(db, program, SUB_IN_COLLECTION, r.id));
      await batch.commit();
    }
    return { ok: true };
  } catch (error) {
    reportFirestoreError("sub-in clear failed", error, programPath(program, SUB_IN_COLLECTION));
    return failure(error, "Could not clear the requests.");
  }
}
