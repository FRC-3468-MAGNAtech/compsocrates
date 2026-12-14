import { describe, expect, it } from "vitest";
import { DEMO_JOIN_MIN_MS, demoExpired, demoModeJoins, demoModeOn, demoTimeLeft, demoUidFor, demoUntilOf } from "@/lib/demo/demo-sign-in";

describe("Demo account", () => {
  it("gives each admin one Demo account id", () => {
    expect(demoUidFor("abc")).toBe("demo_abc");
    expect(demoUidFor("x".repeat(200)).length).toBeLessThanOrEqual(128);
  });
});

describe("demo end time", () => {
  it("reads the claim and says when it is over", () => {
    expect(demoUntilOf({ demoUntil: 100 })).toBe(100);
    expect(demoUntilOf({})).toBeNull();
    expect(demoUntilOf({ demoUntil: "100" })).toBeNull();
    expect(demoExpired({ demoUntil: 100 }, 99)).toBe(false);
    expect(demoExpired({ demoUntil: 100 }, 100)).toBe(true);
    expect(demoExpired({ uid: "someone" }, 1e15)).toBe(false); // a normal sign-in never expires this way
  });
  it("shows the minutes left, rounded up", () => {
    expect(demoTimeLeft(60 * 60000, 0)).toBe("60 min left");
    expect(demoTimeLeft(30000, 0)).toBe("1 min left");
    expect(demoTimeLeft(0, 5)).toBe("0 min left");
  });
});

describe("demo mode (the home page sparkle)", () => {
  it("is on only until its end time", () => {
    expect(demoModeOn(2000, 1000)).toBe(true);
    expect(demoModeOn(1000, 1000)).toBe(false);
    expect(demoModeOn(null, 1000)).toBe(false);
    expect(demoModeOn(undefined, 1000)).toBe(false);
  });

  it("joins a running demo with time left, so a second click never signs the presenter out", () => {
    const now = 1_000_000;
    expect(demoModeJoins({ demoUntil: now + DEMO_JOIN_MIN_MS }, now)).toBe(true);
    expect(demoModeJoins({ demoUntil: now + DEMO_JOIN_MIN_MS - 1 }, now)).toBe(false);
    expect(demoModeJoins({ demoUntil: now + DEMO_JOIN_MIN_MS * 3, endedAt: now - 1 }, now)).toBe(false);
    expect(demoModeJoins(null, now)).toBe(false);
  });
});
