import { describe, expect, it } from "vitest";
import { fillLegacyBottomNectar } from "@/data/ftc/legacy-values";
import { readEntryValues } from "@/data/ftc/scouting";

describe("fillLegacyBottomNectar (T-043)", () => {
  it("reads an old Bottom Nectar on as one flower, and off as none", () => {
    expect(fillLegacyBottomNectar({ flowerBottomNectar: true, flowerPollenNectar: 3 })).toEqual({ flowerBottomNectar: true, flowerPollenNectar: 3, flowerBottomNectarCount: 1 });
    expect(fillLegacyBottomNectar({ flowerBottomNectar: false })).toEqual({ flowerBottomNectar: false, flowerBottomNectarCount: 0 });
  });

  it("leaves the owned count and the owners absent (not recorded)", () => {
    const out = fillLegacyBottomNectar({ flowerBottomNectar: true });
    expect("flowerOwnedCount" in out).toBe(false);
    expect("flowerOwner1" in out).toBe(false);
  });

  it("never overrides a count an entry already holds, and returns the same object when nothing is filled", () => {
    const withCount = { flowerBottomNectar: true, flowerBottomNectarCount: 3 };
    expect(fillLegacyBottomNectar(withCount)).toBe(withCount);
    const none = { autoLeave: true };
    expect(fillLegacyBottomNectar(none)).toBe(none);
    const odd = { flowerBottomNectar: "yes" };
    expect(fillLegacyBottomNectar(odd)).toBe(odd);
  });

  it("is applied when an entry's values are read, from the values map and from a schema v1 `fields` map", () => {
    expect(readEntryValues({ values: { flowerBottomNectar: true } })?.flowerBottomNectarCount).toBe(1);
    expect(readEntryValues({ fields: { flowerBottomNectar: false }, comments: "ok" })).toEqual({ flowerBottomNectar: false, flowerBottomNectarCount: 0, comments: "ok" });
  });
});
