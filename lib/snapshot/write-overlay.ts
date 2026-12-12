// READ REDUCTION 2b: this device's own recent writes, laid over a snapshot (pure logic, no Firebase, no React). One overlay per dataset (practice sessions, scouting
// entries): `createWriteOverlay()` gives each its own notes and listeners.
//
// A snapshot of a team's documents can be up to its TTL old, but a scout who has just saved must see the change at once. Every write this device makes is noted by
// document id; a list served from a snapshot then reads those few documents directly (one read each, once) and lays them over the snapshot's rows. A note is dropped
// once a snapshot built clearly after the write has arrived (it holds the change), or after a day.

export type WriteTouch = { id: string; at: number; deleted: boolean };

/** A snapshot counts as holding a write only when it was built this long AFTER the write (clock differences, and a build that was already running). */
export const OVERLAY_MARGIN_MS = 60_000;
export const OVERLAY_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type WriteOverlay = {
  /** Note that this device wrote (or deleted) one document. The caller passes the program the write went to. */
  note(program: string, id: string, options?: { deleted?: boolean; at?: number }): void;
  /** Hooks that show a snapshot subscribe here to be told about a new write. */
  subscribe(listener: () => void): () => void;
  /** The notes a snapshot built at `builtAt` does not yet cover, oldest first. Expired and covered notes are forgotten. */
  pending(program: string, builtAt: number, now?: number): WriteTouch[];
  /** Test hook. */
  reset(): void;
};

export function createWriteOverlay(): WriteOverlay {
  const touches = new Map<string, Map<string, WriteTouch>>(); // program -> document id -> the latest touch
  const listeners = new Set<() => void>();
  return {
    note(program, id, options = {}) {
      let byId = touches.get(program);
      if (!byId) touches.set(program, (byId = new Map()));
      byId.set(id, { id, at: options.at ?? Date.now(), deleted: options.deleted === true });
      listeners.forEach((l) => l());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    pending(program, builtAt, now = Date.now()) {
      const byId = touches.get(program);
      if (!byId) return [];
      const out: WriteTouch[] = [];
      for (const [id, touch] of byId) {
        if (now - touch.at > OVERLAY_MAX_AGE_MS || builtAt >= touch.at + OVERLAY_MARGIN_MS) byId.delete(id);
        else out.push(touch);
      }
      return out.sort((a, b) => a.at - b.at);
    },
    reset() {
      touches.clear();
      listeners.clear();
    },
  };
}

export const touchKey = (program: string, touch: WriteTouch): string => `${program}|${touch.id}|${touch.at}`;

/**
 * The snapshot's rows with the pending notes applied: a deleted document is removed; a written one is replaced by (or added from) its fresh copy, `fetched` by
 * `touchKey`; a document that could not be found is removed. A touched document whose copy has not arrived yet leaves the snapshot's row as it is. Order: the snapshot's
 * rows first (replaced in place), then new documents in the order they were written. A copy for another team is never added (`teamId` is the list's team).
 */
export function applyWriteOverlay<T extends { id: string; teamId: string }>(
  base: readonly T[],
  pending: readonly WriteTouch[],
  fetched: ReadonlyMap<string, T | null>,
  program: string,
  teamId: string
): T[] {
  if (pending.length === 0) return base as T[];
  const out = [...base];
  for (const touch of pending) {
    const at = out.findIndex((s) => s.id === touch.id);
    if (touch.deleted) {
      if (at >= 0) out.splice(at, 1);
      continue;
    }
    const key = touchKey(program, touch);
    if (!fetched.has(key)) continue; // not read yet
    const copy = fetched.get(key) ?? null;
    if (copy === null || copy.teamId !== teamId) {
      if (at >= 0) out.splice(at, 1);
    } else if (at >= 0) out[at] = copy;
    else out.push(copy);
  }
  return out;
}
