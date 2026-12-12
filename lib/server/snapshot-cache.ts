import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { revalidateTag, unstable_cache } from "next/cache";
import { CACHE_ENTRY_CAP_BYTES, FINGERPRINT_SAFETY_NET_SECONDS, chunkBySize, refreshWaitMs, toJsonSafe, type CacheStatus, type SnapshotDataset } from "@/lib/snapshot/model";

/**
 * THE SHARED CACHE of the snapshot routes (read reduction 2a). One part of a dataset (a team's roster, a program's library) is built from Firestore once per TTL and
 * served from Next's persisted data cache (`unstable_cache`) to every authorized member, whichever server instance answers. Nothing here reads the request, so it
 * is safe inside a cache scope; the caller has already authorized the team, and the key is made from that team only.
 *
 * FRESHNESS IS BY TIME SLOT (T-085). A part is stored as a manifest `{ builtAt, buildId, chunkCount, ... }` whose cache key includes the TTL and the time slot
 * `floor(now / TTL)`, with each chunk of rows in its own cache entry (a cache entry may not exceed 2 MB, so a chunk is cut at about 1.2 MB of JSON). A new period is
 * therefore a plain miss that rebuilds and stores a new manifest: NO expiry is involved, and a copy is never older than the TTL (the owner can change a TTL in
 * `appSettings/global.snapshotTtl` without a deploy; a new TTL is a new key). Why not expire the old one: `revalidateTag(tag, { expire: 0 })` takes effect at the END
 * of the request, so an entry stored by the rebuild in the same request was itself expired and the next request built again (found by the T-085 experiment; the
 * mocked tests applied the expiry at once and could not see it). Only a Refresh (older than the refresh throttle) and a forced rebuild still use `revalidateTag`;
 * the one after them is a miss that rebuilds once more, which is acceptable for a user-initiated, throttled action.
 *
 * THE CHANGE-CHECK (T-278). A part that offers a `fingerprint` (the library parts: a count and the newest change stamp, 2 reads) computes it on a new time slot
 * instead of rebuilding at once, and looks up a second cache entry keyed by (part, fingerprint, 6-hour bucket). Found: the new slot's manifest reuses that build's
 * chunks, with `builtAt` set to now (the moment the copy was confirmed current), and the part reports `unchanged`. Not found: it builds as before and stores the
 * build under that entry too. The bucket is the safety net for a write that skips the stamp. Refresh and a forced rebuild skip the check, and their tag expiry
 * also removes the fingerprint entries, so the slot after a Refresh builds once more (never reuses a build older than the Refresh). A fingerprint that cannot be
 * read (an index Firestore refuses, say) falls back to a plain build: the check may save reads, it may never stop the library from being served.
 *
 * NO CACHE READ INSIDE A CACHE CALLBACK (fixed 2026-12-11). Next never READS the cache for an `unstable_cache` called inside another one's callback (it runs the
 * callback and only writes; next/dist/server/web/spec-extension/unstable-cache.js: "when we are nested inside of other unstable_cache's we should bypass cache").
 * The first T-278 build looked the fingerprint entry up from inside the slot's callback, so on Vercel it never found it and every new slot rebuilt (checklist Q1).
 * So the slot entry now holds only WHAT the slot found (the manifest itself, or the fingerprint), and the fingerprint entry is looked up by `getPart` at the top
 * level. Writes inside a callback (the chunks of a build) are fine. The test stub (test-stubs/fake-next-cache.ts) follows the same rule.
 *
 * ONE FUNCTION WRITES AND READS A CHUNK (fixed 2026-12-12). Next keys an entry by the callback's SOURCE TEXT as well as the key parts
 * (`${cb.toString()}-${keyParts}`). The chunks were written by one function and read by another, so no other instance ever found a chunk: it rebuilt (REBUILD
 * with no Refresh), and that rebuild's tag expiry also removed the change-check's entries. Both sides now call `cachedChunk`, whose callback is `chunkSource`;
 * the stub keys by the source text too.
 *
 * HONEST LIMITS: whether the persisted cache is shared between instances depends on the host (checked on a preview with the `x-snapshot-cache` header). When a rebuild
 * fails the route serves the last copy THIS instance built or served (marked stale), because the expiry has already removed the shared one. A chunk over the cache cap
 * is never cached silently: it is reported (`oversize`) and held in this instance's memory for the TTL instead.
 */

const LONG_LIFETIME_SECONDS = 60 * 60 * 24 * 30;
const FAILURE_BACKOFF_MS = 30_000;
/** A copy kept in memory for stale serving is worth at most this much (datasets of a later phase can be large). */
const MEMORY_COPY_MAX_BYTES = 6 * 1024 * 1024;

export type PartSpec = {
  program: string;
  dataset: SnapshotDataset;
  /** `roster`, `library`, `library-own`: what part of the dataset this is. */
  name: string;
  /** The team for a team's part, `*` for a program-wide part. Derived by the server from the caller's user document, never taken from a request. */
  scope: string;
  ttlSeconds: number;
  refresh: boolean;
  /** Rebuild whatever the TTL and the throttle say (the route sets it once when a chunk it needs has left the shared cache). */
  force?: boolean;
  build: () => Promise<unknown[]>;
  /** T-278: a cheap answer to "has the source changed?" (same string = unchanged). Parts without one rebuild at every new time slot. */
  fingerprint?: () => Promise<string>;
  now?: number;
};

export type Manifest = { v: 1; buildId: string; builtAt: number; chunkCount: number; bytes: number[]; rows: number; oversize: boolean };

export type PartResult = {
  manifest: Manifest;
  status: CacheStatus;
  stale: boolean;
  refreshWaitMs: number | null;
  oversize: boolean;
  /** A new time slot found the source unchanged by its fingerprint and reused the last build (T-278; the status is still MISS). */
  unchanged: boolean;
  /** The rows of one chunk. */
  chunk: (index: number) => Promise<unknown[]>;
};

/** A chunk the manifest names is no longer in the shared cache and this instance does not hold it: the caller rebuilds once (`force`). */
export class ChunkMissing extends Error {}

/** Chunks built by THIS instance and not yet (or never) readable from the shared cache: the bridge that puts a chunk into the cache, and the stale/oversize fallback. */
const memory = new Map<string, { manifest: Manifest; chunks: unknown[][]; at: number }>();
/**
 * What a time slot found, as its cache entry holds it: the manifest itself (a part with no change-check, a Refresh or forced rebuild, a check that could not be
 * read), or the fingerprint the change-check read at the slot's start (`at`); the manifest for it is then looked up OUTSIDE the slot's callback (see the header).
 */
type SlotValue = { kind: "manifest"; manifest: Manifest } | { kind: "fingerprint"; fingerprint: string; at: number };
/** One build or check per key at a time in this instance: requests that arrive together share it. */
const inflight = new Map<string, Promise<unknown>>();
function once<T>(key: string, run: () => Promise<T>): Promise<T> {
  const running = inflight.get(key) as Promise<T> | undefined;
  if (running) return running;
  const task = run().finally(() => inflight.delete(key));
  inflight.set(key, task);
  return task;
}
const failures = new Map<string, { at: number; error: unknown }>();
/** The chunks of a build while they are being written (any size; `memory` keeps only small ones). */
const staged = new Map<string, unknown[][]>();

/**
 * THE one callback of every chunk entry, for writing and reading alike (Next keys an entry by its callback's source text, see the header). It answers from this
 * instance only: a build being written, or one it holds in memory. Anywhere else the entry is missing from the shared cache, so it throws `ChunkMissing`.
 */
async function chunkSource(key: string, buildId: string, index: number): Promise<unknown[]> {
  const held = memory.get(key);
  const rows = staged.get(`${key}|${buildId}`)?.[index] ?? (held && held.manifest.buildId === buildId ? held.chunks[index] : undefined);
  if (!rows) throw new ChunkMissing(`chunk ${index} of ${buildId} is gone`);
  return rows;
}
const cachedChunk = (key: string, tag: string, buildId: string, index: number): Promise<unknown[]> =>
  unstable_cache(chunkSource, ["snapshot", "v1", "chunk"], { tags: [tag], revalidate: LONG_LIFETIME_SECONDS })(key, buildId, index);

export function resetSnapshotCacheForTests(): void {
  memory.clear();
  inflight.clear();
  failures.clear();
  staged.clear();
}

const keyOf = (spec: Pick<PartSpec, "program" | "dataset" | "name" | "scope">) => `${spec.program}:${spec.dataset}:${spec.name}:${spec.scope}`;
/** A tag is at most 256 characters; a long key is hashed. Tags never leave the server. */
const tagOf = (key: string) => `snap:${key.length <= 200 ? key : createHash("sha256").update(key).digest("hex")}`;

async function buildAndStore(spec: PartSpec, key: string, tag: string, now: number): Promise<Manifest> {
  const rows = ((await spec.build()) ?? []).map((row) => toJsonSafe(row));
  const { chunks, bytes } = chunkBySize(rows);
  const buildId = `${now.toString(36)}-${randomBytes(4).toString("hex")}`;
  const oversize = bytes.some((b) => b > CACHE_ENTRY_CAP_BYTES - 64 * 1024);
  const manifest: Manifest = { v: 1, buildId, builtAt: now, chunkCount: chunks.length, bytes, rows: rows.length, oversize };
  const total = bytes.reduce((a, b) => a + b, 0);
  if (total <= MEMORY_COPY_MAX_BYTES || oversize) memory.set(key, { manifest, chunks, at: now });
  if (!oversize) {
    // Put each chunk into the shared cache under its own key (the build id and the index), through the same function every reader uses.
    const id = `${key}|${buildId}`;
    staged.set(id, chunks);
    try {
      await Promise.all(chunks.map((_, i) => cachedChunk(key, tag, buildId, i)));
    } finally {
      staged.delete(id);
    }
  }
  return manifest;
}

/**
 * What a new time slot holds (runs INSIDE the slot's cache callback, so it must not read the cache): with a change-check, the fingerprint read now; without one,
 * or when `skipCheck` (Refresh, forced rebuild), or when the check cannot be read, a new build.
 */
async function resolveSlot(spec: PartSpec, key: string, tag: string, now: number, skipCheck: boolean): Promise<SlotValue> {
  if (!spec.fingerprint || skipCheck) return { kind: "manifest", manifest: await buildAndStore(spec, key, tag, now) };
  try {
    return { kind: "fingerprint", fingerprint: await spec.fingerprint(), at: now };
  } catch (err) {
    console.warn("snapshot change-check failed, rebuilding:", err instanceof Error ? err.message : "unknown error");
    return { kind: "manifest", manifest: await buildAndStore(spec, key, tag, now) };
  }
}

/**
 * The build stored for (part, fingerprint, 6-hour bucket of the slot's start), or a new build stored there (T-278). Called at the TOP level of `getPart`, never
 * inside another cache callback, so the cache is really read. `fresh`: this call built it.
 */
async function byFingerprint(spec: PartSpec, key: string, tag: string, fingerprint: string, slotAt: number, now: number): Promise<{ manifest: Manifest; fresh: boolean }> {
  const hash = createHash("sha256").update(fingerprint).digest("hex").slice(0, 32);
  const bucket = Math.floor(slotAt / (FINGERPRINT_SAFETY_NET_SECONDS * 1000));
  let fresh = false;
  const manifest = await unstable_cache(
    async (): Promise<Manifest> => {
      fresh = true;
      return once(`${key}|fingerprint|${hash}|${bucket}`, () => buildAndStore(spec, key, tag, now));
    },
    ["snapshot", "v1", key, "fingerprint", hash, String(bucket)],
    // A bucket is never read again once it has passed; within it the entry is at most 6 hours old, so it never goes stale while it can be asked for.
    { tags: [tag], revalidate: FINGERPRINT_SAFETY_NET_SECONDS * 2 }
  )();
  return { manifest, fresh };
}

/**
 * One part of a dataset, from the cache when fresh and rebuilt when not. `status`: HIT (served from the cache, fresh), MISS (nothing cached for this time slot, a new
 * period included: built now), REBUILD (cached, but a Refresh or a forced rebuild expired it: built now), THROTTLED (a Refresh arrived inside the throttle and the copy is still within its TTL: served as it is, with the wait).
 */
export async function getPart(spec: PartSpec): Promise<PartResult> {
  const now = spec.now ?? Date.now();
  const key = keyOf(spec);
  const tag = tagOf(key);

  // The TTL and the time slot are part of the key: a new period (or a new TTL) is a plain miss, never an expiry (see the header).
  const ttlSeconds = Math.max(1, spec.ttlSeconds);
  const slot = Math.floor(now / (ttlSeconds * 1000));
  let built = false;
  let unchanged = false;
  // A forced rebuild, and the second call after a Refresh, never trust the fingerprint: the person asked for a new read.
  let skipCheck = spec.force === true;
  let slotBuilt = false;
  const slotCache = unstable_cache(
    async (): Promise<SlotValue> => {
      slotBuilt = true;
      return once(`${key}|slot|${ttlSeconds}|${slot}|${skipCheck ? "skip" : "check"}`, () => resolveSlot(spec, key, tag, now, skipCheck));
    },
    // v2: the entry holds a SlotValue (v1 held the manifest itself).
    ["snapshot", "v2", key, "slot", String(ttlSeconds), String(slot)],
    // A slot is never read again once it has passed, so its entry need not outlive two periods.
    { tags: [tag], revalidate: Math.max(ttlSeconds * 2, 60) }
  );
  // The slot's manifest. A fingerprint is turned into its build HERE, outside the slot's callback, where the cache is really read (see the header).
  const manifestCache = async (): Promise<Manifest> => {
    slotBuilt = false;
    const value = await slotCache();
    if (value.kind === "manifest") {
      built = slotBuilt;
      unchanged = false;
      return value.manifest;
    }
    const found = await byFingerprint(spec, key, tag, value.fingerprint, value.at, now);
    built = slotBuilt || found.fresh;
    // A new slot that found its build: reused, no documents read. Its age is the slot's start, when the copy was confirmed current.
    unchanged = slotBuilt && !found.fresh;
    return found.fresh ? found.manifest : { ...found.manifest, builtAt: Math.max(found.manifest.builtAt, value.at) };
  };

  const serveStale = (error: unknown): PartResult => {
    const held = memory.get(key);
    if (!held) throw error;
    return resultFrom(held.manifest, held.chunks, "HIT", true, null, key, tag);
  };

  // A rebuild failed a moment ago: do not hit Firestore again for every request; serve the last copy (or the same failure).
  const recent = failures.get(key);
  if (recent && now - recent.at < FAILURE_BACKOFF_MS) return serveStale(recent.error);

  let manifest: Manifest;
  try {
    manifest = await manifestCache();
  } catch (error) {
    failures.set(key, { at: now, error });
    return serveStale(error);
  }
  let status: CacheStatus = built ? "MISS" : "HIT";
  let wait: number | null = null;

  if (!built) {
    // Within the slot the copy is fresh by construction; only a forced rebuild or a Refresh past the throttle expires it.
    const remaining = spec.refresh ? refreshWaitMs(manifest.builtAt, now) : 0;
    if (spec.force || (spec.refresh && remaining === 0)) {
      skipCheck = true;
      revalidateTag(tag, { expire: 0 });
      try {
        manifest = await manifestCache();
      } catch (error) {
        failures.set(key, { at: now, error });
        return serveStale(error);
      }
      status = built ? "REBUILD" : "HIT";
    } else if (spec.refresh) {
      status = "THROTTLED";
      wait = remaining;
    }
  }
  if (built) failures.delete(key);
  return resultFrom(manifest, null, status, false, wait, key, tag, built && unchanged);
}

function resultFrom(manifest: Manifest, held: unknown[][] | null, status: CacheStatus, stale: boolean, wait: number | null, key: string, tag: string, unchanged = false): PartResult {
  const chunk = async (index: number): Promise<unknown[]> => {
    if (index < 0 || index >= manifest.chunkCount) return [];
    if (held) return held[index] ?? [];
    // This instance built it (or the cap forbade caching): serve from memory without asking the cache.
    const mine = memory.get(key);
    if (mine && mine.manifest.buildId === manifest.buildId && (manifest.oversize || mine.chunks[index])) return mine.chunks[index] ?? [];
    return cachedChunk(key, tag, manifest.buildId, index);
  };
  return { manifest, status, stale, refreshWaitMs: wait, oversize: manifest.oversize, unchanged, chunk };
}
