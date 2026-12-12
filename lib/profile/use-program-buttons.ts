"use client";

import { useEffect, useState } from "react";
import { PROGRAM_IDS, type ProgramId } from "@/config/programs/types";
import { db, isFirebaseConfigured } from "@/lib/firebase/client";
import { getDoc } from "@/lib/firebase/metered";
import { programDoc, programPath } from "@/lib/firebase/paths";
import { reportFirestoreError } from "@/lib/firestore-errors";
import { useProgram } from "@/lib/program/context";
import { profilePrograms, type ProgramTeams } from "@/lib/profile/program-buttons";

// T-050: the per-program stat buttons on a profile. For each OTHER program, one read of the viewer's own user document there and, when they have a
// team, one read of the person's (refused by the rules unless they share it). Read once per profile opened, never kept open. A refused read
// means "not a teammate there"; any other failure is reported and the button is simply not offered.

function teamOf(data: Record<string, unknown> | undefined): string | null {
  const t = data?.teamId;
  return typeof t === "string" && t !== "" ? t : null;
}

async function readTeam(program: ProgramId, uid: string): Promise<string | null> {
  try {
    const snap = await getDoc(programDoc(db, program, "users", uid));
    return snap.exists() ? teamOf(snap.data()) : null;
  } catch (err) {
    if ((err as { code?: string }).code !== "permission-denied") reportFirestoreError("profile program buttons: team read failed", err, `${programPath(program, "users")}/${uid}`);
    return null;
  }
}

/** The programs whose stats the profile offers, current first in program order; null while the reads answer. */
export function useProfilePrograms(uid: string, viewerUid: string | null): ProgramId[] | null {
  const current = useProgram();
  const key = viewerUid ? `${current}|${uid}|${viewerUid}` : null;
  const [held, setHeld] = useState<{ key: string; programs: ProgramId[] } | null>(null);

  useEffect(() => {
    if (!key || !viewerUid || !isFirebaseConfigured()) return;
    let cancelled = false;
    const isSelf = uid === viewerUid;
    void Promise.all(
      PROGRAM_IDS.filter((p) => p !== current).map(async (program): Promise<ProgramTeams> => {
        const viewerTeam = await readTeam(program, viewerUid);
        const personTeam = viewerTeam && !isSelf ? await readTeam(program, uid) : null;
        return { program, viewerTeam, personTeam };
      })
    ).then((others) => {
      if (!cancelled) setHeld({ key, programs: profilePrograms(PROGRAM_IDS, current, others, isSelf) });
    });
    return () => {
      cancelled = true;
    };
  }, [key, uid, viewerUid, current]);

  if (!key || !isFirebaseConfigured()) return [current];
  return held?.key === key ? held.programs : null;
}
