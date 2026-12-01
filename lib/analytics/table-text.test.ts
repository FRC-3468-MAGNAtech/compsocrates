import { describe, expect, it } from "vitest";
import { HEADER_CHAR_PX, HEADER_PADDING_PX, HEADER_SORT_ICON_PX, fitColumnWidth, headerMinWidth } from "@/lib/analytics/table-text";

// T-053: a column is never narrower than its header label needs, so header text cannot spill into the next column.
describe("headerMinWidth", () => {
  it("is the longest word of the label plus the cell padding (a label wraps between words)", () => {
    expect(headerMinWidth("Auto Score", false)).toBe(Math.ceil(5 * HEADER_CHAR_PX + HEADER_PADDING_PX));
    expect(headerMinWidth("Endgame Climb Level", false)).toBe(Math.ceil(7 * HEADER_CHAR_PX + HEADER_PADDING_PX));
  });
  it("adds room for the sort arrow on a sortable column", () => {
    expect(headerMinWidth("Team", true)).toBe(headerMinWidth("Team", false) + HEADER_SORT_ICON_PX);
  });
  it("copes with an empty label, extra spaces and one very long word", () => {
    expect(headerMinWidth("", false)).toBe(HEADER_PADDING_PX);
    expect(headerMinWidth("  a   b ", false)).toBe(Math.ceil(HEADER_CHAR_PX + HEADER_PADDING_PX));
    expect(headerMinWidth("Supercalifragilistic", false)).toBeGreaterThan(150);
  });
});

describe("fitColumnWidth", () => {
  it("keeps a width that is already wide enough", () => {
    expect(fitColumnWidth(200, "Auto Score", true)).toBe(200);
  });
  it("widens a column whose label needs more, and never narrows one", () => {
    const needed = headerMinWidth("Cycle (count) Average", true);
    expect(fitColumnWidth(60, "Cycle (count) Average", true)).toBe(needed);
    expect(fitColumnWidth(60, "Cycle (count) Average", true)).toBeGreaterThan(60);
  });
});
