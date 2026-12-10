/**
 * One live source per key, shared by every reader in the tab and reference-counted (the pattern of `lib/flag-states.ts`, made generic for T-240 (c)). The first
 * reader of a key starts the source; later readers get the last value at once and every later one; the source stops when the last reader leaves. A key that is
 * started again after that opens a fresh source.
 *
 * `start` receives an `emit` that replaces the key's value and tells every reader; it returns the function that stops the source.
 */
export type SharedSubscription<T> = {
  /** Listens to the key's value; returns the function that stops listening. */
  subscribe: (key: string, listener: (value: T) => void) => () => void;
  /** The key's last value, or undefined while no source runs or none has answered yet. */
  current: (key: string) => T | undefined;
  /** Readers of the key (for tests and diagnostics). */
  readers: (key: string) => number;
};

type Entry<T> = { listeners: Set<(value: T) => void>; value: { v: T } | null; stop: () => void };

export function sharedSubscription<T>(start: (key: string, emit: (value: T) => void) => () => void): SharedSubscription<T> {
  const entries = new Map<string, Entry<T>>();
  return {
    subscribe(key, listener) {
      let entry = entries.get(key);
      if (!entry) {
        const created: Entry<T> = { listeners: new Set([listener]), value: null, stop: () => {} };
        entries.set(key, created);
        entry = created;
        let stopped = false;
        const stop = start(key, (value) => {
          if (stopped) return;
          created.value = { v: value };
          [...created.listeners].forEach((l) => l(value));
        });
        created.stop = () => {
          stopped = true;
          stop();
        };
      } else {
        entry.listeners.add(listener);
        if (entry.value) listener(entry.value.v);
      }
      const active = entry;
      return () => {
        if (!active.listeners.delete(listener)) return;
        if (active.listeners.size > 0) return;
        active.stop();
        if (entries.get(key) === active) entries.delete(key);
      };
    },
    current: (key) => entries.get(key)?.value?.v,
    readers: (key) => entries.get(key)?.listeners.size ?? 0,
  };
}
