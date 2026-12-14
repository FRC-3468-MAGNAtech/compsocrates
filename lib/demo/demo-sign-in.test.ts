import { describe, expect, it } from "vitest";
import {
  DEMO_CODE_ALPHABET,
  DEMO_CODE_LENGTH,
  DEMO_JOIN_MIN_MS,
  DEMO_PREPARED_CODE_LENGTH,
  KONAMI_SEQUENCE,
  demoCodeFromBytes,
  demoExpired,
  demoModeJoins,
  demoModeOn,
  demoPollState,
  demoPreparedRedeemable,
  demoRequestApprovable,
  demoTimeLeft,
  demoUidFor,
  demoUntilOf,
  formatDemoCode,
  konamiStep,
  normalizeDemoCode,
} from "@/lib/demo/demo-sign-in";

describe("demo codes", () => {
  it("builds a code from the unambiguous alphabet", () => {
    const code = demoCodeFromBytes([0, 1, 2, 24, 25, 255]);
    expect(code).toHaveLength(DEMO_CODE_LENGTH);
    for (const ch of code) expect(DEMO_CODE_ALPHABET).toContain(ch);
    expect(() => demoCodeFromBytes([1, 2])).toThrow();
  });

  it("reads a typed code in any case, with a dash or spaces", () => {
    expect(normalizeDemoCode("acd-efg")).toBe("ACDEFG");
    expect(normalizeDemoCode(" AC DE FG ")).toBe("ACDEFG");
    expect(normalizeDemoCode("ACDEF")).toBeNull();
    expect(normalizeDemoCode("ACDEF0")).toBeNull(); // 0 is not in the alphabet
    expect(normalizeDemoCode(42)).toBeNull();
    expect(formatDemoCode("ACDEFG")).toBe("ACD-EFG");
  });

  it("gives each approver one Demo account id", () => {
    expect(demoUidFor("abc")).toBe("demo_abc");
    expect(demoUidFor("x".repeat(200)).length).toBeLessThanOrEqual(128);
  });
});

describe("request states", () => {
  const base = { code: "ACDEFG", createdAt: 0, expiresAt: 1000 };
  it("is pending until it expires, then expired", () => {
    expect(demoPollState({ ...base, status: "pending" }, 500)).toBe("pending");
    expect(demoPollState({ ...base, status: "pending" }, 1000)).toBe("expired");
    expect(demoPollState(null, 0)).toBe("expired");
  });
  it("is ready once approved, and used once claimed", () => {
    expect(demoPollState({ ...base, status: "approved", demoUntil: 5000 }, 2000)).toBe("ready");
    expect(demoPollState({ ...base, status: "approved", demoUntil: 5000 }, 5000)).toBe("expired");
    expect(demoPollState({ ...base, status: "claimed", demoUntil: 5000 }, 2000)).toBe("used");
  });
  it("can be approved only while pending and fresh", () => {
    expect(demoRequestApprovable({ ...base, status: "pending" }, 999)).toBe(true);
    expect(demoRequestApprovable({ ...base, status: "pending" }, 1000)).toBe(false);
    expect(demoRequestApprovable({ ...base, status: "approved", demoUntil: 9 }, 10)).toBe(false);
    expect(demoRequestApprovable(null, 0)).toBe(false);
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

describe("Konami code", () => {
  it("is done after the whole sequence, and restarts on a wrong key", () => {
    let p = 0;
    let done = false;
    for (const key of KONAMI_SEQUENCE) ({ progress: p, done } = konamiStep(p, key));
    expect(done).toBe(true);
    expect(p).toBe(0);
    expect(konamiStep(3, "x")).toEqual({ progress: 0, done: false });
    expect(konamiStep(3, "ArrowUp")).toEqual({ progress: 1, done: false });
    expect(konamiStep(9, "A")).toEqual({ progress: 0, done: true }); // caps lock
  });
});

describe("prepared demo codes (owner, 2026-12-14)", () => {
  const base = { code: "ACDEFGHJ", createdAt: 0, expiresAt: 1000 };
  it("are 8 characters, shown as two groups of 4, typed in any case or spacing", () => {
    expect(demoCodeFromBytes(new Uint8Array(8), DEMO_PREPARED_CODE_LENGTH)).toHaveLength(8);
    expect(formatDemoCode("ACDEFGHJ")).toBe("ACDE-FGHJ");
    expect(normalizeDemoCode("acde fghj", DEMO_PREPARED_CODE_LENGTH)).toBe("ACDEFGHJ");
    expect(normalizeDemoCode("ACD-EFG", DEMO_PREPARED_CODE_LENGTH)).toBeNull();
  });
  it("work once and only until they expire; they are never approved or polled", () => {
    expect(demoPreparedRedeemable({ ...base, status: "prepared" }, 999)).toBe(true);
    expect(demoPreparedRedeemable({ ...base, status: "prepared" }, 1000)).toBe(false);
    expect(demoPreparedRedeemable({ ...base, status: "claimed" }, 1)).toBe(false);
    expect(demoPreparedRedeemable({ ...base, status: "cancelled" }, 1)).toBe(false);
    expect(demoRequestApprovable({ ...base, status: "prepared" }, 1)).toBe(false);
    expect(demoPollState({ ...base, status: "prepared" }, 1)).toBe("expired");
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
