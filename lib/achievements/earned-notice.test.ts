import { describe, expect, it } from "vitest";
import { afterSeen, earnedKey, earnedNoticeText, parseSeen, pendingEarned } from "./earned-notice";

// T-322: the popup for newly earned achievements.

const a = { key: "first-session", name: "First Session" };
const b = { key: "ten-sessions", name: "10 Sessions" };
const c = { key: "frc:custom", name: "Custom" };

describe("pendingEarned", () => {
  it("a browser with no list only records what is earned (no replay of the past)", () => {
    expect(pendingEarned([a, b], null)).toEqual({ announce: [], baseline: ["first-session", "ten-sessions"] });
  });
  it("announces earned achievements this browser has not seen", () => {
    expect(pendingEarned([a, b, c], ["first-session"])).toEqual({ announce: [b, c], baseline: null });
    expect(pendingEarned([a], ["first-session"]).announce).toEqual([]);
  });
  it("stores the announced ones once seen, without duplicates", () => {
    expect(afterSeen(["first-session"], [b, a])).toEqual(["first-session", "ten-sessions"]);
    expect(afterSeen(null, [c])).toEqual(["frc:custom"]);
  });
});

describe("keys and text", () => {
  it("a built-in has one key for every program; a team's own one is keyed by its program", () => {
    expect(earnedKey({ id: "first-session", builtin: true }, "ftc")).toBe("first-session");
    expect(earnedKey({ id: "custom", builtin: false }, "frc")).toBe("frc:custom");
  });
  it("names the first and counts the rest", () => {
    expect(earnedNoticeText([])).toBeNull();
    expect(earnedNoticeText([a])).toEqual({ title: "Achievement earned", detail: "First Session" });
    expect(earnedNoticeText([a, b, c])?.detail).toBe("First Session and 2 more");
  });
  it("reads only a stored list of strings", () => {
    expect(parseSeen(null)).toBeNull();
    expect(parseSeen("not json")).toBeNull();
    expect(parseSeen('{"a":1}')).toBeNull();
    expect(parseSeen('["a","b"]')).toEqual(["a", "b"]);
  });
});
