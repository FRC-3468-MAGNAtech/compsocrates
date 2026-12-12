import { describe, expect, it } from "vitest";
import { storageKey } from "@/config/brand";
import { parseTopbarCollapsed, TOPBAR_COLLAPSED_KEY } from "@/lib/topbar-collapse";

describe("the phone top bar's collapsed flag", () => {
  it("is collapsed only for the stored value 1", () => {
    expect(parseTopbarCollapsed("1")).toBe(true);
    expect(parseTopbarCollapsed(null)).toBe(false);
    expect(parseTopbarCollapsed("0")).toBe(false);
    expect(parseTopbarCollapsed("true")).toBe(false);
  });

  it("uses a brand storage key", () => {
    expect(TOPBAR_COLLAPSED_KEY).toBe(storageKey("topbarCollapsed"));
  });
});
