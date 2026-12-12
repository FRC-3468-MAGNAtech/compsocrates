import { describe, expect, it } from "vitest";
import { addDays, inJudgingWindow, judgingWindows, JUDGING_LOOKBACK_DAYS, type JudgingEvent } from "@/lib/recap/judging";

const TZ = "America/Detroit";
const A: JudgingEvent = { key: "2026miket", dateStart: "2026-03-05", dateEnd: "2026-03-07", timezone: TZ };
const B: JudgingEvent = { key: "2026mimid", dateStart: "2026-04-08", dateEnd: "2026-04-10", timezone: TZ };
const at = (iso: string) => Date.parse(iso);

/** The event a card time belongs to, or null. */
function owner(events: readonly JudgingEvent[], ms: number): string | null {
  const windows = judgingWindows(events, "tba");
  const hits = [...windows.entries()].filter(([, w]) => inJudgingWindow(w, ms)).map(([key]) => key);
  expect(hits.length).toBeLessThanOrEqual(1); // windows never overlap
  return hits[0] ?? null;
}

describe("judgingWindows (T-112: the next-event rule)", () => {
  it("uses a 60-day lookback", () => {
    expect(JUDGING_LOOKBACK_DAYS).toBe(60);
    expect(addDays("2026-03-05", -60)).toBe("2026-01-04");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("starts the first window 60 days before the event and ends it on the end date", () => {
    const w = judgingWindows([A], "tba").get("2026miket");
    expect(w).toMatchObject({ fromDay: "2026-01-04", toDay: "2026-03-07", zone: TZ });
  });

  it("starts the next window the day after the previous event ends, so a card is counted once", () => {
    const w = judgingWindows([B, A], "tba"); // given out of order
    expect(w.get("2026mimid")).toMatchObject({ fromDay: "2026-03-08", toDay: "2026-04-10" });
  });

  it("gives a card to the first event that ends on or after it", () => {
    expect(owner([A, B], at("2026-02-10T17:00:00Z"))).toBe("2026miket");
    expect(owner([A, B], at("2026-03-06T17:00:00Z"))).toBe("2026miket"); // written during the event
    expect(owner([A, B], at("2026-03-20T17:00:00Z"))).toBe("2026mimid"); // prep for the next one
    expect(owner([A, B], at("2026-04-10T17:00:00Z"))).toBe("2026mimid"); // on the last day
  });

  it("drops a card written after every event, and one written more than 60 days before the first", () => {
    expect(owner([A, B], at("2026-04-11T17:00:00Z"))).toBeNull();
    expect(owner([A, B], at("2025-12-01T17:00:00Z"))).toBeNull();
    expect(owner([A, B], at("2026-01-03T17:00:00Z"))).toBeNull();
    expect(owner([A, B], at("2026-01-04T17:00:00Z"))).toBe("2026miket");
  });

  it("reads the calendar day in the event's own time zone", () => {
    // 2026-03-07 22:00 in Detroit (EST) is 2026-03-08 03:00 UTC: still the last day of A. One hour past midnight there belongs to B.
    expect(owner([A, B], at("2026-03-08T03:00:00Z"))).toBe("2026miket");
    expect(owner([A, B], at("2026-03-08T06:00:00Z"))).toBe("2026mimid");
  });

  it("leaves out an event with no end date (no guessing) and keeps the rest working", () => {
    const undated: JudgingEvent = { key: "2026nodate", dateStart: "", dateEnd: "" };
    const w = judgingWindows([undated, { key: "2026bare" }, A], "tba");
    expect([...w.keys()]).toEqual(["2026miket"]);
    expect(inJudgingWindow(undefined, at("2026-03-06T17:00:00Z"))).toBe(false);
  });

  it("counts the same event given twice, in different letter case, once", () => {
    const w = judgingWindows([A, { ...A, key: "2026MIKET" }], "tba");
    expect(w.size).toBe(1);
  });

  it("treats a missing start as a one-day event and a start after the end as the end", () => {
    expect(judgingWindows([{ key: "2026a", dateEnd: "2026-05-02" }], "tba").get("2026a")?.fromDay).toBe("2026-03-03");
    expect(judgingWindows([{ key: "2026a", dateStart: "2026-06-01", dateEnd: "2026-05-02" }], "tba").get("2026a")?.fromDay).toBe("2026-03-03");
  });

  it("gives two events that end the same day to one of them only", () => {
    const x: JudgingEvent = { key: "2026aaa", dateStart: "2026-03-05", dateEnd: "2026-03-07", timezone: TZ };
    const y: JudgingEvent = { key: "2026bbb", dateStart: "2026-03-05", dateEnd: "2026-03-07", timezone: TZ };
    expect(owner([y, x], at("2026-03-06T17:00:00Z"))).toBe("2026aaa");
  });

  it("rejects a non-finite card time", () => {
    expect(inJudgingWindow(judgingWindows([A], "tba").get("2026miket"), Number.NaN)).toBe(false);
  });
});
