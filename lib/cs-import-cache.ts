// T-240 (a): a per-device copy of the CS-imported practice matches (CS `practiceMatches`, about 2,700 documents, written only by the owner's import scripts).
// Without it every page load and every new tab read the whole collection again; with it a device reads it at most once a day.
//
//  - Kept in IndexedDB, not localStorage: the converted matches are far larger than `lib/legacy-cache.ts`'s 400,000-character cap.
//  - Keyed by the signed-in account (and a format version), held 24 hours. A different key or an older copy reads fresh.
//  - Cleared on sign-out and by the Refresh controls ("Refresh old entries" in Analytics, the snapshot Refresh). A team or program switch keeps it:
//    the collection is the same for every team.
//  - Never an error: no IndexedDB (tests, some private modes), a failed open or a failed write means the read runs as it always did.
import { storageKey } from "@/config/brand";

export const CS_IMPORT_DEVICE_TTL_MS = 24 * 60 * 60 * 1000;
/** Bump when `csPracticeMatchesToLibrary`'s output changes shape, so an old copy is not shown. */
export const CS_IMPORT_FORMAT = 1;

const SLOT_ID = "practiceMatches";
const STORE_NAME = "slots";

export type CsImportSlot = { id: string; key: string; at: number; value: unknown };

/** Where the copy lives: IndexedDB in the browser, a Map in tests. */
export type CsImportStore = {
  get(id: string): Promise<CsImportSlot | undefined>;
  put(slot: CsImportSlot): Promise<void>;
  clear(): Promise<void>;
};

/** The key of a copy: the account and the format version. An empty uid (not signed in) has no key, so nothing is kept. */
export const csImportKey = (uid: string | null | undefined): string | null => (uid ? `${uid}|v${CS_IMPORT_FORMAT}` : null);

/** The kept rows when `slot` belongs to `key` and is younger than 24 hours; else null. Pure. */
export function freshRows<T>(slot: CsImportSlot | undefined, key: string, now: number): T[] | null {
  if (!slot || slot.key !== key || typeof slot.at !== "number" || now < slot.at || now - slot.at >= CS_IMPORT_DEVICE_TTL_MS) return null;
  return Array.isArray(slot.value) ? (slot.value as T[]) : null;
}

const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed."));
  });

const done = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction failed."));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
  });

/** The IndexedDB store; throws when IndexedDB cannot be opened. */
export async function createIndexedDbCsImportStore(factory: IDBFactory = indexedDB): Promise<CsImportStore> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = factory.open(storageKey("csImport"), 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE_NAME, { keyPath: "id" });
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error ?? new Error("Couldn't open IndexedDB."));
    open.onblocked = () => reject(new Error("IndexedDB is blocked."));
  });
  return {
    get: (id) => request(db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(id) as IDBRequest<CsImportSlot | undefined>),
    put: (slot) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(slot);
      return done(tx);
    },
    clear: () => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      return done(tx);
    },
  };
}

/** A Map-backed store (tests). */
export function createMemoryCsImportStore(): CsImportStore & { slots: Map<string, CsImportSlot> } {
  const slots = new Map<string, CsImportSlot>();
  return {
    slots,
    get: async (id) => slots.get(id),
    put: async (slot) => void slots.set(slot.id, slot),
    clear: async () => slots.clear(),
  };
}

let storePromise: Promise<CsImportStore | null> | null = null;
let generation = 0;

function openStore(): Promise<CsImportStore | null> {
  if (!storePromise) {
    storePromise = typeof indexedDB === "undefined" ? Promise.resolve(null) : createIndexedDbCsImportStore().catch(() => null);
  }
  return storePromise;
}

/** Test hook: use `store` (null = no IndexedDB) instead of the browser's; undefined goes back to the default. */
export function setCsImportStoreForTests(store: CsImportStore | null | undefined): void {
  storePromise = store === undefined ? null : Promise.resolve(store);
}

/** Changes on every clear: a page-load copy taken before a clear is no longer used, and a read started before it is not kept. */
export const csImportGeneration = (): number => generation;

/** The device copy for `key`, or null (none, another account, older than 24 hours, no IndexedDB, unreadable). */
export async function readCsImportRows<T>(key: string, now: number = Date.now()): Promise<T[] | null> {
  try {
    const store = await openStore();
    return store ? freshRows<T>(await store.get(SLOT_ID), key, now) : null;
  } catch {
    return null;
  }
}

/** Keep `rows` under `key`, unless the cache was cleared since `startedAt` (the generation the read began in). Returns false when not kept. */
export async function writeCsImportRows(key: string, rows: readonly unknown[], startedAt: number, now: number = Date.now()): Promise<boolean> {
  if (startedAt !== generation) return false;
  try {
    const store = await openStore();
    if (!store || startedAt !== generation) return false;
    await store.put({ id: SLOT_ID, key, at: now, value: rows });
    return true;
  } catch {
    return false;
  }
}

/** Forget the device copy (sign-out, Refresh). Resolves once it is gone, so a caller can reload the page after it. Never throws. */
export async function clearCsImportCache(): Promise<void> {
  generation += 1;
  try {
    const store = await openStore();
    await store?.clear();
  } catch {
    // blocked storage: the copy, if any, stays until its 24 hours are up, and its key still has to match
  }
}

/**
 * Load the rows through the device copy: the kept copy for `key` when fresh, else `fetchRows()` (the Firestore read) and keep its result. A null key (not signed in)
 * skips the copy. A failed fetch rejects as before and keeps nothing.
 */
export async function loadThroughDeviceCache<T>(key: string | null, fetchRows: () => Promise<T[]>, now: () => number = Date.now): Promise<T[]> {
  if (!key) return fetchRows();
  const startedAt = generation;
  const kept = await readCsImportRows<T>(key, now());
  if (kept && startedAt === generation) return kept;
  const rows = await fetchRows();
  await writeCsImportRows(key, rows, startedAt, now());
  return rows;
}
