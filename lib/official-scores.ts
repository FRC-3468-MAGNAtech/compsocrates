"use client";

import { doc, getDoc, setDoc } from "@/lib/firebase/metered";
import { db } from "@/lib/firebase/client";
import { programPath } from "@/lib/firebase/paths";
import { DEFAULT_PROGRAM, type ProgramId } from "@/config/programs/types";
import { officialScoresDocId, parseHandScores, type HandScore } from "@/lib/analytics/official-scores";

/**
 * T-339: the team's hand-entered official scores for one event, `officialScores/{teamId}_{eventKey}` in the program's namespace (the same code for
 * both programs): `{ teamId, eventCode, scores: HandScore[] }`. Team members read it (the accuracy recompute after a scout's save reads it, 1 document);
 * team admins write it (firestore.rules). Never deleted: removing every score leaves an empty list.
 */
const COLLECTION = "officialScores";

const ref = (teamId: string, eventCode: string, program: ProgramId) => doc(db, programPath(program, COLLECTION), officialScoresDocId(teamId, eventCode));

/** The event's hand-entered scores ([] when there are none). A failed read throws; the caller says so. */
export async function getHandScores(teamId: string, eventCode: string, program: ProgramId = DEFAULT_PROGRAM): Promise<HandScore[]> {
  const snap = await getDoc(ref(teamId, eventCode, program));
  return snap.exists() ? parseHandScores(snap.data()) : [];
}

/** Writes the event's whole list (the caller read it, changed one match, and passes the result). */
export async function saveHandScores(teamId: string, eventCode: string, scores: readonly HandScore[], program: ProgramId = DEFAULT_PROGRAM): Promise<void> {
  await setDoc(ref(teamId, eventCode, program), { teamId, eventCode: eventCode.trim().toLowerCase(), scores: scores.map((s) => ({ ...s })) });
}
