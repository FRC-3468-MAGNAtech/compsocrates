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
type Resolved = { manifest: Manifest; unchanged: boolean };
const inflight = new Map<string, Promise<Resolved>>();
const failures = new Map<string, { at: number; error: unknown }>();

export function resetSnapshotCacheForTests(): void {
  memory.clear();
  inflight.clear();
  failures.clear();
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
    // Put each chunk into the shared cache under its own key (the build id and the index).
    await Promise.all(
      chunks.map((_, i) =>
        unstable_cache(
          // Runs only on a cache miss, which for a chunk of the build just made is always: the closure holds the rows (no per-instance memory needed for big datasets).
          async () => chunks[i],
          ["snapshot", "v1", key, "chunk", buildId, String(i)],
          { tags: [tag], revalidate: LONG_LIFETIME_SECONDS }
        )()
      )
    );
  }
  return manifest;
}

/**
 * The manifest of a new time slot (T-278): with a fingerprint, the build stored for (part, fingerprint, 6-hour bucket) when there is one, else a new build stored
 * there too; without one, or when `skipCheck` (Refresh, forced rebuild), a new build.
 */
async function resolveManifest(spec: PartSpec, key: string, tag: string, now: number, skipCheck: boolean): Promise<Resolved> {
  if (!spec.fingerprint || skipCheck) return { manifest: await buildAndStore(spec, key, tag, now), unchanged: false };
  let fingerprint: string;
  try {
    fingerprint = await spec.fingerprint();
  } catch (err) {
    console.warn("snapshot change-check failed, rebuilding:", err instanceof Error ? err.message : "unknown error");
    return { manifest: await buildAndStore(spec, key, tag, now), unchanged: false };
  }
  const bucket = Math.floor(now / (FINGERPRINT_SAFETY_NET_SECONDS * 1000));
  let fresh = false;
  const stored = await unstable_cache(
    async (): Promise<Manifest> => {
      fresh = true;
      return buildAndStore(spec, key, tag, now);
    },
    ["snapshot", "v1", key, "fingerprint", createHash("sha256").update(fingerprint).digest("hex").slice(0, 32), String(bucket)],
    // A bucket is never read again once it has passed; within it the entry is at most 6 hours old, so it never goes stale while it can be asked for.
    { tags: [tag], revalidate: FINGERPRINT_SAFETY_NET_SECONDS * 2 }
  )();
  return fresh ? { manifest: stored, unchanged: false } : { manifest: { ...stored, builtAt: now }, unchanged: true };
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
  const manifestCache = unstable_cache(
    async (): Promise<Manifest> => {
      built = true;
      let task = inflight.get(key);
      if (!task) {
        task = resolveManifest(spec, key, tag, now, skipCheck).finally(() => inflight.delete(key));
        inflight.set(key, task);
      }
      const resolved = await task;
      unchanged = resolved.unchanged;
      return resolved.manifest;
    },
    ["snapshot", "v1", key, "manifest", String(ttlSeconds), String(slot)],
    // A slot is never read again once it has passed, so its manifest need not outlive two periods.
    { tags: [tag], revalidate: Math.max(ttlSeconds * 2, 60) }
  );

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
    return unstable_cache(
      async () => {
        const again = memory.get(key);
        const rowsOfChunk = again && again.manifest.buildId === manifest.buildId ? again.chunks[index] : undefined;
        if (!rowsOfChunk) throw new ChunkMissing(`chunk ${index} of ${manifest.buildId} is gone`);
        return rowsOfChunk;
      },
      ["snapshot", "v1", key, "chunk", manifest.buildId, String(index)],
      { tags: [tag], revalidate: LONG_LIFETIME_SECONDS }
    )();
  };
  return { manifest, status, stale, refreshWaitMs: wait, oversize: manifest.oversize, unchanged, chunk };
}
