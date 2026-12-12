import { describe, expect, it } from "vitest";
import type { ScoutEntry } from "@/lib/scout-entries";
import { rowExcluded } from "./data-table";

// T-223: a row left out of the stats for any reason is struck through, as in the old app.
describe("rowExcluded", () => {
  const row = (excluded: boolean, isExcluded?: boolean) => ({ excluded, ...(isExcluded === undefined ? {} : { isExcluded }) }) as unknown as ScoutEntry & { isExcluded?: boolean };
  it("is excluded when the entry is, or when only its practice session or a failed re-scout check leaves it out", () => {
    expect(rowExcluded(row(true))).toBe(true);
    expect(rowExcluded(row(false, true))).toBe(true);
    expect(rowExcluded(row(true, false))).toBe(true);
  });
  it("is not excluded otherwise", () => {
    expect(rowExcluded(row(false))).toBe(false);
    expect(rowExcluded(row(false, false))).toBe(false);
  });
});
