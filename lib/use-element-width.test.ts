import { describe, expect, it } from "vitest";
import { NARROW_PANEL_PX, isNarrowWidth } from "@/lib/use-element-width";

describe("isNarrowWidth (T-308)", () => {
  it("a phone and the practice form column are narrow; the full form is not", () => {
    expect(isNarrowWidth(343)).toBe(true);
    expect(isNarrowWidth(420)).toBe(true);
    expect(isNarrowWidth(885)).toBe(false);
  });
  it("the boundary is 36rem, and an unmeasured panel gets the full layout", () => {
    expect(isNarrowWidth(NARROW_PANEL_PX - 1)).toBe(true);
    expect(isNarrowWidth(NARROW_PANEL_PX)).toBe(false);
    expect(isNarrowWidth(null)).toBe(false);
  });
});
