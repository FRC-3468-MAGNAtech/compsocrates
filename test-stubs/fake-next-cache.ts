// A stand-in for `next/cache` in node tests: `unstable_cache` keeps JSON-serialized results by (key parts + arguments) and honors tags, `revalidateTag` marks every entry carrying
// the tag stale. It is only a model of the persisted data cache (shared by every "instance" in a test); the real one is Next's. Test-only.
import { AsyncLocalStorage } from "node:async_hooks";

type Entry = { value: string; tags: string[]; at: number };
const store = new Map<string, Entry>();
const revalidatedAt = new Map<string, number>();
let clock = 1;
export const cacheCalls = { hits: 0, misses: 0 };

export function resetFakeNextCache(): void {
  store.clear();
  revalidatedAt.clear();
  pendingTags.clear();
  clock = 1;
  cacheCalls.hits = 0;
  cacheCalls.misses = 0;
}
/** Every cache entry's key and serialized size, for tests of the 2 MB cap. */
export const cacheEntries = (): { key: string; bytes: number }[] => [...store].map(([key, e]) => ({ key, bytes: Buffer.byteLength(e.value) }));
/** Remove the entries whose key matches (a cache that evicted some entries and kept others). */
export function dropCacheEntries(match: (key: string) => boolean): number {
  let n = 0;
  for (const key of [...store.keys()]) if (match(key) && store.delete(key)) n += 1;
  return n;
}

/**
 * Next's rule for an `unstable_cache` called INSIDE another one's callback (next/dist/server/web/spec-extension/unstable-cache.js, "when we are nested inside of
 * other unstable_cache's we should bypass cache similar to fetches"): the nested call never READS the cache (its callback always runs), but its result is still
 * WRITTEN. Modelled here so a test sees what the real cache does (the T-278 change-check looked its build up from inside the slot's cache and never found it).
 */
const nesting = new AsyncLocalStorage<true>();

export function unstable_cache<A extends unknown[], R>(fn: (...args: A) => Promise<R>, keyParts: string[] = [], options: { tags?: string[]; revalidate?: number | false } = {}) {
  return async (...args: A): Promise<R> => {
    // Next keys an entry by the callback's SOURCE TEXT too (`${cb.toString()}-${keyParts}`, unstable-cache.js): two different functions with the same key parts
    // never share an entry (the snapshot chunks were written by one function and read by another, so no other instance ever found them).
    const key = JSON.stringify([fn.toString(), keyParts, args]);
    const nested = nesting.getStore() === true;
    const hit = nested ? undefined : store.get(key);
    if (hit && !hit.tags.some((t) => (revalidatedAt.get(t) ?? 0) > hit.at)) {
      cacheCalls.hits += 1;
      return JSON.parse(hit.value) as R;
    }
    cacheCalls.misses += 1;
    const value = await nesting.run(true, () => fn(...args));
    store.set(key, { value: JSON.stringify(value), tags: options.tags ?? [], at: (clock += 1) });
    return JSON.parse(JSON.stringify(value)) as R;
  };
}

/** Tags expired during the current request: in Next the expiry is applied AGAIN at the end of the request (T-085), so entries stored later in the same request are expired too. */
const pendingTags = new Set<string>();

export function revalidateTag(tag: string): void {
  clock += 1;
  revalidatedAt.set(tag, clock);
  pendingTags.add(tag);
}

/** Call when a request ends (tests do it after each call): applies the tag expiries made during the request to everything stored so far, like Next does. */
export function settleRevalidations(): void {
  for (const tag of pendingTags) {
    clock += 1;
    revalidatedAt.set(tag, clock);
  }
  pendingTags.clear();
}
