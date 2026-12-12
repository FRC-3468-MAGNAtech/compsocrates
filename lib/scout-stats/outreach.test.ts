import { describe, expect, it } from "vitest";
import type { PracticeSession } from "@/lib/practice-sessions";
import { EMPTY_OUTREACH_SETTINGS, OUTREACH_LIMITS, cleanWindowName, isDay, localDay, newWindow, parseOutreachSettings, sessionsInWindow, validateOutreachInput } from "./outreach";

// Times below have no "Z", so they are read in the machine's own time zone, the same way `localDay` reads them: the tests do not depend on where they run.
const session = (finishedAt: string | null, startedAt = "2026-03-01T10:00:00"): PracticeSession => ({ startedAt, finishedAt }) as PracticeSession;
const win = (over: Partial<{ id: string; name: string; startDate: string; endDate: string }> = {}) => ({ id: "o1", name: "Science fair", startDate: "2026-03-04", endDate: "2026-03-05", ...over });

describe("isDay", () => {
  it("accepts real calendar days only", () => {
    expect(isDay("2026-03-04")).toBe(true);
    expect(isDay("2028-02-29")).toBe(true);
    for (const bad of ["2026-02-30", "2027-02-29", "2026-13-01", "2026-3-4", "26-03-04", "2026-03-04T10:00", "", 5, null, undefined]) expect(isDay(bad)).toBe(false);
  });
});

describe("parseOutreachSettings", () => {
  it("reads a stored document, newest event first, and drops a bad window without throwing", () => {
    const parsed = parseOutreachSettings({
      version: 3,
      windows: [
        win({ id: "a", name: "Spring", startDate: "2026-03-01", endDate: "2026-03-02" }),
        win({ id: "b", name: "Fall", startDate: "2026-10-01", endDate: "2026-10-01" }),
        win({ id: "bad1", endDate: "2026-02-01" }), // ends before it starts
        win({ id: "bad2", startDate: "nope" }),
        win({ id: "a", name: "Duplicate id" }),
        win({ id: "bad/3" }),
        win({ id: "bad4", name: "   " }),
        "junk",
      ],
      updatedAt: 5,
      updatedBy: "u",
    });
    expect(parsed.version).toBe(3);
    expect(parsed.windows.map((w) => w.id)).toEqual(["b", "a"]);
    expect(parsed).toMatchObject({ updatedAt: 5, updatedBy: "u" });
  });
  it("anything that is not a document is the empty settings", () => {
    for (const raw of [null, undefined, 3, "x", []]) expect(parseOutreachSettings(raw)).toEqual(EMPTY_OUTREACH_SETTINGS);
    expect(parseOutreachSettings({ version: -1, windows: "x" })).toMatchObject({ version: 0, windows: [] });
  });
  it("keeps at most the limit", () => {
    const many = Array.from({ length: OUTREACH_LIMITS.windowsMax + 5 }, (_, i) => win({ id: `w${i}`, name: `E${i}` }));
    expect(parseOutreachSettings({ windows: many }).windows).toHaveLength(OUTREACH_LIMITS.windowsMax);
  });
});

describe("validateOutreachInput", () => {
  it("accepts a list, cleans the names and sorts newest first; an empty list clears them all", () => {
    const ok = validateOutreachInput({ windows: [win({ id: "a", name: "  Spring   fair <b> ", startDate: "2026-03-01", endDate: "2026-03-01" }), win({ id: "b", startDate: "2026-09-01", endDate: "2026-09-03" })] });
    expect(ok).toMatchObject({ ok: true });
    if (ok.ok) expect(ok.windows.map((w) => [w.id, w.name])).toEqual([["b", "Science fair"], ["a", "Spring fair b"]]);
    expect(validateOutreachInput({ windows: [] })).toEqual({ ok: true, windows: [] });
  });
  it("two events may overlap", () => {
    expect(validateOutreachInput({ windows: [win({ id: "a" }), win({ id: "b", startDate: "2026-03-05", endDate: "2026-03-06" })] })).toMatchObject({ ok: true });
  });
  it.each([
    ["not a list", { windows: "x" }, "invalid_windows"],
    ["no list", {}, "invalid_windows"],
    ["a row that is not an object", { windows: [3] }, "invalid_windows"],
    ["a bad id", { windows: [win({ id: "a b" })] }, "invalid_id"],
    ["a repeated id", { windows: [win(), win()] }, "duplicate_id"],
    ["a blank name", { windows: [win({ name: "  " })] }, "invalid_name"],
    ["a name that is only markup characters", { windows: [win({ name: "<>" })] }, "invalid_name"],
    ["a day that is not a date", { windows: [win({ startDate: "2026-02-30" })] }, "invalid_date"],
    ["a missing last day", { windows: [{ id: "x", name: "N", startDate: "2026-03-01" }] }, "invalid_date"],
    ["a last day before the first", { windows: [win({ startDate: "2026-03-05", endDate: "2026-03-04" })] }, "invalid_range"],
    ["too many", { windows: Array.from({ length: OUTREACH_LIMITS.windowsMax + 1 }, (_, i) => win({ id: `w${i}` })) }, "too_many"],
  ])("rejects %s", (_label, input, code) => {
    expect(validateOutreachInput(input)).toMatchObject({ ok: false, code });
  });
  it("a name is cut to the limit", () => {
    expect(cleanWindowName("x".repeat(200))).toHaveLength(OUTREACH_LIMITS.nameMax);
  });
});

describe("which sessions fall in a window", () => {
  const w = { startDate: "2026-03-04", endDate: "2026-03-05" };
  it("counts the day a session finished, both end days included", () => {
    const sessions = [session("2026-03-03T23:59:00"), session("2026-03-04T00:01:00"), session("2026-03-05T23:30:00"), session("2026-03-06T00:00:00")];
    expect(sessionsInWindow(sessions, w).map((s) => s.finishedAt)).toEqual(["2026-03-04T00:01:00", "2026-03-05T23:30:00"]);
  });
  it("falls back to the day it started when it has no finish time, and leaves out a session with no usable time", () => {
    expect(sessionsInWindow([session(null, "2026-03-04T09:00:00")], w)).toHaveLength(1);
    expect(sessionsInWindow([session(null, "2026-03-09T09:00:00")], w)).toHaveLength(0);
    expect(sessionsInWindow([session(null, "not a time"), { startedAt: "", finishedAt: null } as PracticeSession], w)).toHaveLength(0);
  });
  it("localDay reads a timestamp as the visitor's own calendar day", () => {
    expect(localDay("2026-03-04T12:00:00")).toBe("2026-03-04");
    expect(localDay("")).toBeNull();
    expect(localDay(null)).toBeNull();
    expect(localDay("garbage")).toBeNull();
  });
});

describe("newWindow", () => {
  it("starts empty on the given day with an id the server accepts", () => {
    const n = newWindow("2026-03-04", "abc123");
    expect(n).toEqual({ id: "oabc123", name: "", startDate: "2026-03-04", endDate: "2026-03-04" });
    expect(validateOutreachInput({ windows: [{ ...n, name: "Named" }] })).toMatchObject({ ok: true });
  });
});
