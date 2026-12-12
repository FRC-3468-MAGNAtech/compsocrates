import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CS_IMPORT_DEVICE_TTL_MS,
  CS_IMPORT_FORMAT,
  clearCsImportCache,
  createMemoryCsImportStore,
  csImportGeneration,
  csImportKey,
  freshRows,
  loadThroughDeviceCache,
  readCsImportRows,
  setCsImportStoreForTests,
  writeCsImportRows,
} from "@/lib/cs-import-cache";

// T-240 (a): the device copy of the CS-imported practice matches (24 hours, per account, cleared by sign-out and Refresh).
const T0 = 1_700_000_000_000;

describe("csImportKey", () => {
  it("is the account plus the format version, and none without an account", () => {
    expect(csImportKey("u1")).toBe(`u1|v${CS_IMPORT_FORMAT}`);
    expect(csImportKey("")).toBeNull();
    expect(csImportKey(null)).toBeNull();
    expect(csImportKey(undefined)).toBeNull();
  });
});

describe("freshRows", () => {
  const slot = { id: "practiceMatches", key: "k", at: T0, value: [{ id: "a" }] };
  it("returns the rows for the same key within 24 hours", () => {
    expect(freshRows(slot, "k", T0)).toEqual([{ id: "a" }]);
    expect(freshRows(slot, "k", T0 + CS_IMPORT_DEVICE_TTL_MS - 1)).toEqual([{ id: "a" }]);
  });
  it("returns null at 24 hours, for another key, a time before the copy, no slot or a non-array value", () => {
    expect(freshRows(slot, "k", T0 + CS_IMPORT_DEVICE_TTL_MS)).toBeNull();
    expect(freshRows(slot, "other", T0)).toBeNull();
    expect(freshRows(slot, "k", T0 - 1)).toBeNull();
    expect(freshRows(undefined, "k", T0)).toBeNull();
    expect(freshRows({ ...slot, value: { id: "a" } }, "k", T0)).toBeNull();
  });
});

describe("device copy", () => {
  let store: ReturnType<typeof createMemoryCsImportStore>;
  beforeEach(() => {
    store = createMemoryCsImportStore();
    setCsImportStoreForTests(store);
  });
  afterEach(() => setCsImportStoreForTests(undefined));

  it("keeps and returns rows for the key", async () => {
    expect(await writeCsImportRows("k", [{ id: "a" }], csImportGeneration(), T0)).toBe(true);
    expect(await readCsImportRows("k", T0 + 1000)).toEqual([{ id: "a" }]);
    expect(await readCsImportRows("other", T0 + 1000)).toBeNull();
  });

  it("clear forgets the copy and refuses a write started before it", async () => {
    const gen = csImportGeneration();
    await writeCsImportRows("k", [{ id: "a" }], gen, T0);
    await clearCsImportCache();
    expect(store.slots.size).toBe(0);
    expect(csImportGeneration()).toBe(gen + 1);
    expect(await writeCsImportRows("k", [{ id: "b" }], gen, T0)).toBe(false);
    expect(await readCsImportRows("k", T0)).toBeNull();
  });

  it("loadThroughDeviceCache reads once, then serves the copy until 24 hours pass", async () => {
    const fetchRows = vi.fn(async () => [{ id: "a" }]);
    let now = T0;
    expect(await loadThroughDeviceCache("k", fetchRows, () => now)).toEqual([{ id: "a" }]);
    expect(await loadThroughDeviceCache("k", fetchRows, () => now)).toEqual([{ id: "a" }]);
    expect(fetchRows).toHaveBeenCalledTimes(1);
    now = T0 + CS_IMPORT_DEVICE_TTL_MS;
    await loadThroughDeviceCache("k", fetchRows, () => now);
    expect(fetchRows).toHaveBeenCalledTimes(2);
  });

  it("another account reads fresh, and so does any read after a clear", async () => {
    const fetchRows = vi.fn(async () => [{ id: "a" }]);
    await loadThroughDeviceCache("k1", fetchRows, () => T0);
    await loadThroughDeviceCache("k2", fetchRows, () => T0);
    expect(fetchRows).toHaveBeenCalledTimes(2);
    await clearCsImportCache();
    await loadThroughDeviceCache("k2", fetchRows, () => T0);
    expect(fetchRows).toHaveBeenCalledTimes(3);
  });

  it("a failed read rejects and keeps nothing", async () => {
    await expect(loadThroughDeviceCache("k", async () => Promise.reject(new Error("denied")), () => T0)).rejects.toThrow("denied");
    expect(store.slots.size).toBe(0);
  });

  it("no key (not signed in) skips the copy", async () => {
    const fetchRows = vi.fn(async () => [{ id: "a" }]);
    await loadThroughDeviceCache(null, fetchRows, () => T0);
    await loadThroughDeviceCache(null, fetchRows, () => T0);
    expect(fetchRows).toHaveBeenCalledTimes(2);
    expect(store.slots.size).toBe(0);
  });
});

describe("without IndexedDB", () => {
  beforeEach(() => setCsImportStoreForTests(null));
  afterEach(() => setCsImportStoreForTests(undefined));

  it("reads every time, as before, and never throws", async () => {
    const fetchRows = vi.fn(async () => [{ id: "a" }]);
    await loadThroughDeviceCache("k", fetchRows, () => T0);
    await loadThroughDeviceCache("k", fetchRows, () => T0);
    expect(fetchRows).toHaveBeenCalledTimes(2);
    await expect(clearCsImportCache()).resolves.toBeUndefined();
  });

  it("a store whose reads and writes fail is the same as none", async () => {
    setCsImportStoreForTests({ get: () => Promise.reject(new Error("x")), put: () => Promise.reject(new Error("x")), clear: () => Promise.reject(new Error("x")) });
    const fetchRows = vi.fn(async () => [{ id: "a" }]);
    expect(await loadThroughDeviceCache("k", fetchRows, () => T0)).toEqual([{ id: "a" }]);
    await expect(clearCsImportCache()).resolves.toBeUndefined();
  });
});
