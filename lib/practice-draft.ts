import { storageKey } from "@/config/brand";
import type { ProgramId } from "@/config/programs/types";
import type { FormValues, StickyNote } from "@/lib/forms/types";

// T-323: leaving Practice Scouting in the middle of a robot no longer loses that robot. While a robot is scouted, its answers, comment notes and the video time
// are kept in this browser (no Firestore write; the owner chose "This device only", 2026-12-13). Coming back offers Resume at that robot and video time.
// One draft per person and program; it belongs to one session and one robot, and anything else is ignored.

export type PracticeDraft = {
  sessionId: string;
  seasonId: string;
  mode: "trial" | "competitive";
  difficulty: string | null;
  /** Which robot of the session (0-based) and its team number. */
  robotIndex: number;
  robotCount: number;
  teamNumber: number;
  values: Partial<FormValues>;
  notes: StickyNote[];
  /** Seconds into the match video. */
  videoTime: number;
  /** When it was saved (ISO). */
  savedAt: string;
};

const key = (program: ProgramId, uid: string) => `${storageKey("practice-draft")}:${program}:${uid}`;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A stored draft, or null for anything that is not one (old shape, broken JSON). */
export function parseDraft(raw: string | null): PracticeDraft | null {
  if (!raw) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(v)) return null;
  const { sessionId, seasonId, mode, difficulty, robotIndex, robotCount, teamNumber, values, notes, videoTime, savedAt } = v;
  if (typeof sessionId !== "string" || !sessionId || typeof seasonId !== "string") return null;
  if (mode !== "trial" && mode !== "competitive") return null;
  if (typeof robotIndex !== "number" || typeof robotCount !== "number" || typeof teamNumber !== "number" || typeof videoTime !== "number" || typeof savedAt !== "string") return null;
  if (!isRecord(values) || !Array.isArray(notes)) return null;
  return { sessionId, seasonId, mode, difficulty: typeof difficulty === "string" ? difficulty : null, robotIndex, robotCount, teamNumber, values: values as Partial<FormValues>, notes: notes as StickyNote[], videoTime: Math.max(0, videoTime), savedAt };
}

/** The draft to restore for this session's current robot, or null. */
export function draftFor(draft: PracticeDraft | null, session: { id: string; robotIndex: number; teamNumber: number }): PracticeDraft | null {
  return draft && draft.sessionId === session.id && draft.robotIndex === session.robotIndex && draft.teamNumber === session.teamNumber ? draft : null;
}

/** Is a draft still worth offering for a session in this state? Only an open session whose current robot is the draft's. */
export function draftStillOpen(draft: PracticeDraft, session: { status: string; completedRobots: readonly number[] } | null): boolean {
  return !!session && (session.status === "in-progress" || session.status === "paused") && session.completedRobots.length === draft.robotIndex;
}

export function readDraft(program: ProgramId, uid: string): PracticeDraft | null {
  try {
    return parseDraft(window.localStorage.getItem(key(program, uid)));
  } catch {
    return null;
  }
}

export function writeDraft(program: ProgramId, uid: string, draft: PracticeDraft): void {
  try {
    window.localStorage.setItem(key(program, uid), JSON.stringify(draft));
  } catch {
    /* storage full or blocked: the robot is not kept, as before */
  }
}

export function clearDraft(program: ProgramId, uid: string): void {
  try {
    window.localStorage.removeItem(key(program, uid));
  } catch {
    /* nothing stored */
  }
}
