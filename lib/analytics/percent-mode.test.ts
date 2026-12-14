import { describe, expect, it } from "vitest";
import { parsePercentMode, percentIn, percentLabel } from "./percent-mode";

describe("percent mode (T-388)", () => {
  it("defaults to similarity", () => {
    expect(parsePercentMode(null)).toBe("similarity");
    expect(parsePercentMode("junk")).toBe("similarity");
    expect(parsePercentMode("difference")).toBe("difference");
  });
  it("similarity is 100 less the difference", () => {
    expect(percentIn("similarity", 8)).toBe(92);
    expect(percentIn("difference", 8)).toBe(8);
    expect(percentIn("similarity", 12.3)).toBe(87.7);
    expect(percentLabel("similarity", 0)).toBe("100% similar");
    expect(percentLabel("difference", 25)).toBe("25% different");
  });
});
