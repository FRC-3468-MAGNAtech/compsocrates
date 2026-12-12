// READ REDUCTION 2b, practice sessions: this device's own recent writes, laid over a snapshot. The logic is shared with the entries overlay (`write-overlay.ts`); this
// module keeps the session names every caller and test already uses.
//
// A snapshot of the team's practice sessions can be up to its TTL old, but a scout who has just finished a session must see it at once (Match Select's "Scouted" status,
// Scout Accuracy, My Scouting). Every write this device makes to a session is noted here by document id; a list served from a snapshot then reads those few documents
// directly (one read each, once) and lays them over the snapshot's rows.
import { applyWriteOverlay, createWriteOverlay, type WriteTouch } from "@/lib/snapshot/write-overlay";

export { OVERLAY_MARGIN_MS, OVERLAY_MAX_AGE_MS, touchKey } from "@/lib/snapshot/write-overlay";
export type SessionTouch = WriteTouch;

const sessions = createWriteOverlay();

/** Note that this device wrote (or deleted) one session document. The caller passes the program the write went to. */
export const noteSessionWrite = (program: string, id: string, options: { deleted?: boolean; at?: number } = {}): void => sessions.note(program, id, options);

/** Hooks that show a snapshot subscribe here to be told about a new write. */
export const subscribeSessionWrites = (listener: () => void): (() => void) => sessions.subscribe(listener);

/** The notes a snapshot built at `builtAt` does not yet cover, oldest first. Expired and covered notes are forgotten. */
export const pendingSessionTouches = (program: string, builtAt: number, now: number = Date.now()): SessionTouch[] => sessions.pending(program, builtAt, now);

/** The snapshot's sessions with the pending notes applied (see `applyWriteOverlay`). */
export const applySessionOverlay = applyWriteOverlay;

/** Test hook. */
export const resetSessionOverlayForTests = (): void => sessions.reset();
