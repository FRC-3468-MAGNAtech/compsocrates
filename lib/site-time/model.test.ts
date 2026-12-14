import { describe, expect, it } from "vitest";
import {
  addActive,
  addPage,
  daysToSave,
  FLUSH_EVERY_MS,
  formatActiveTime,
  localDay,
  MIN_HIDDEN_GAP_MS,
  mergePending,
  parsePending,
  recentMonths,
  shouldFlush,
  siteTimeDocId,
  siteTimeMonth,
  sortSiteTime,
  TICK_MS,
  toSiteTimeRow,
} from "./model";

const NOON = new Date(2026, 11, 13, 12, 0, 0).getTime();

describe("site time (T-345)", () => {
  it("adds active time and pages by local day, never more than two ticks at once", () => {
    let p = addActive({}, NOON, TICK_MS);
    p = addActive(p, NOON, 10 * 60_000); // a device that slept counts two ticks, not ten minutes
    p = addPage(addPage(p, NOON), NOON);
    expect(p).toEqual({ "2026-12-13": { activeMs: 3 * TICK_MS, pages: 2 } });
    expect(addActive(p, NOON, -5)).toBe(p);
    const tomorrow = addPage(p, NOON + 86_400_000);
    expect(Object.keys(tomorrow)).toEqual(["2026-12-13", "2026-12-14"]);
    expect(localDay(NOON)).toBe("2026-12-13");
  });

  it("saves on close and on a new visit, on hide only after a gap, and every 30 minutes", () => {
    const p = addActive({}, NOON, TICK_MS);
    expect(shouldFlush("close", NOON, NOON, p)).toBe(true);
    expect(shouldFlush("start", NOON, NOON, p)).toBe(true);
    expect(shouldFlush("hidden", NOON + 60_000, NOON, p)).toBe(false);
    expect(shouldFlush("hidden", NOON + MIN_HIDDEN_GAP_MS, NOON, p)).toBe(true);
    expect(shouldFlush("interval", NOON + FLUSH_EVERY_MS - 1, NOON, p)).toBe(false);
    expect(shouldFlush("interval", NOON + FLUSH_EVERY_MS, NOON, p)).toBe(true);
    expect(shouldFlush("close", NOON, NOON, {})).toBe(false);
    expect(daysToSave({ "2026-12-13": { activeMs: 400, pages: 0 } })).toEqual([]);
  });

  it("reads the stored total tolerantly and merges a failed save back", () => {
    expect(parsePending(null)).toEqual({});
    expect(parsePending("not json")).toEqual({});
    expect(parsePending(JSON.stringify({ "2026-12-13": { activeMs: 5000.4, pages: 2 }, bad: { activeMs: 1 }, "2026-12-14": { activeMs: -3, pages: "x" } }))).toEqual({
      "2026-12-13": { activeMs: 5000, pages: 2 },
    });
    expect(mergePending({ d: { activeMs: 1, pages: 1 } }, { d: { activeMs: 2, pages: 0 }, e: { activeMs: 0, pages: 3 } })).toEqual({ d: { activeMs: 3, pages: 1 }, e: { activeMs: 0, pages: 3 } });
  });

  it("keys records by person and day, and the Audit Log by month", () => {
    expect(siteTimeDocId("T1", "u1", "2026-12-13")).toBe("T1_u1_2026-12-13");
    expect(siteTimeMonth("T1", "2026-12-13")).toBe("T1_2026-12");
    expect(recentMonths("T1", NOON)).toEqual(["T1_2026-12", "T1_2026-11"]);
    expect(recentMonths("T1", new Date(2027, 0, 5).getTime())).toEqual(["T1_2027-01", "T1_2026-12"]);
  });

  it("reads rows and formats the time", () => {
    expect(toSiteTimeRow({ uid: "u", day: "2026-12-13", activeMs: 90_000, pages: 4 })).toEqual({ uid: "u", day: "2026-12-13", activeMs: 90_000, pages: 4 });
    expect(toSiteTimeRow({ uid: "u", day: "13/12" })).toBeNull();
    const rows = sortSiteTime([
      { uid: "a", day: "2026-12-12", activeMs: 5, pages: 0 },
      { uid: "b", day: "2026-12-13", activeMs: 1, pages: 0 },
      { uid: "c", day: "2026-12-13", activeMs: 9, pages: 0 },
    ]);
    expect(rows.map((r) => r.uid)).toEqual(["c", "b", "a"]);
    expect(formatActiveTime(30_000)).toBe("under a minute");
    expect(formatActiveTime(12 * 60_000)).toBe("12 min");
    expect(formatActiveTime(65 * 60_000)).toBe("1 h 5 min");
    expect(formatActiveTime(120 * 60_000)).toBe("2 h");
  });
});
