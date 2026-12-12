// READ REDUCTION 2b (T-240 (b)), scouting entries: this device's own recent saves, edits and deletes, laid over the entries snapshot (`write-overlay.ts`), so a scout sees
// an entry they just saved in My Scouting and Analytics at once, while other people's newest entries arrive with the next snapshot or a Refresh.
import { createWriteOverlay } from "@/lib/snapshot/write-overlay";

const entries = createWriteOverlay();

/** Note that this device wrote (or deleted) one entry document of `program`. */
export const noteEntryWrite = (program: string, id: string, options: { deleted?: boolean; at?: number } = {}): void => entries.note(program, id, options);
export const subscribeEntryWrites = (listener: () => void): (() => void) => entries.subscribe(listener);
export const pendingEntryTouches = (program: string, builtAt: number, now: number = Date.now()) => entries.pending(program, builtAt, now);

/** Test hook. */
export const resetEntryOverlayForTests = (): void => entries.reset();
