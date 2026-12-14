import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isLeftOutEntry, leftOutStorageKey, loadAllLeftOut, loadLeftOut, parseLeftOut, saveLeftOut } from "./grade-left-out";

/** The tests run in Node: a minimal in-memory localStorage on a stand-in window. */
function memoryStorage() {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe("grade left-out matches (T-377)", () => {
  beforeEach(() => vi.stubGlobal("window", { localStorage: memoryStorage() }));
  afterEach(() => vi.unstubAllGlobals());

  it("reads only a list of strings", () => {
    expect([...parseLeftOut('["Qualification-1","Qualification-2"]')]).toEqual(["Qualification-1", "Qualification-2"]);
    expect(parseLeftOut(null).size).toBe(0);
    expect(parseLeftOut("{bad").size).toBe(0);
    expect(parseLeftOut('{"a":1}').size).toBe(0);
    expect([...parseLeftOut('["Q1",2]')]).toEqual(["Q1"]);
  });

  it("saves per team and event, and an empty choice removes the key", () => {
    saveLeftOut("T1", "USEVENT1", new Set(["Qualification-2", "Qualification-1"]));
    expect([...loadLeftOut("T1", "USEVENT1")]).toEqual(["Qualification-1", "Qualification-2"]);
    expect(loadLeftOut("T1", "OTHER").size).toBe(0);
    expect(loadLeftOut("T2", "USEVENT1").size).toBe(0);
    saveLeftOut("T1", "USEVENT1", new Set());
    expect(window.localStorage.getItem(leftOutStorageKey("T1", "USEVENT1"))).toBeNull();
  });

  it("loads every saved event of the team and leaves only those matches' real-event entries out", () => {
    saveLeftOut("T1", "USEVENT1", new Set(["Qualification-1"]));
    saveLeftOut("T1", "USEVENT2", new Set(["Qualification-4"]));
    saveLeftOut("T2", "USEVENT1", new Set(["Qualification-9"]));
    const all = loadAllLeftOut("T1");
    expect([...all.keys()].sort()).toHaveLength(2);
    const entry = (eventCode: string, matchNumber: number, source: "event" | "practice" = "event") => ({ source, eventCode, matchType: "Qualification" as const, matchNumber });
    expect(isLeftOutEntry(all, entry("USEVENT1", 1))).toBe(true);
    expect(isLeftOutEntry(all, entry("USEVENT1", 2))).toBe(false);
    expect(isLeftOutEntry(all, entry("USEVENT2", 4))).toBe(true);
    expect(isLeftOutEntry(all, entry("USEVENT1", 1, "practice"))).toBe(false);
    expect(isLeftOutEntry(new Map(), entry("USEVENT1", 1))).toBe(false);
  });
});
