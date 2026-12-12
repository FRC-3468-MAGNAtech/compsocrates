import { describe, expect, it } from "vitest";
import { pointerField } from "@/lib/forms/alliance-pointers";
import { calculateScore } from "@/lib/forms/scoring";
import { checkForm } from "@/lib/forms/validate";
import { defaultValues } from "@/lib/forms/values";
import { DEFAULT_FTC_FORM_ID, FTC_GAME_FORMS } from "@/lib/ftc/games";

// T-043: the Flower counter of the BIOBUZZ form offers per-flower "pointers" mode (the logic is tested in lib/forms/alliance-pointers.test.ts).
const form = FTC_GAME_FORMS[DEFAULT_FTC_FORM_ID];
const KEY = "flowerPollenNectar";

describe("BIOBUZZ flower pointers config", () => {
  it("offers four flowers on the Pollen and Nectar counter of the Flower group", () => {
    const f = pointerField(form);
    expect(f?.key).toBe(KEY);
    expect(f?.groupId).toBe("flower");
    expect(f?.alliancePointers).toEqual({
      items: 4,
      itemLabel: "Flower",
      label: "Flower scoring pointers",
      toggleKey: "flowerBottomNectarCount",
      ownedKey: "flowerOwnedCount",
      detailKeys: { owner: "flowerOwner", count: "flowerPollen", toggle: "flowerBottom" },
      // T-303 / T-307: a full flower holds 7 (manual Figure 10-5), and the end-of-match record shows in Endgame
      fillMax: 7,
      endSection: "endgame",
    });
  });

  it("names Bottom Nectar, a counter of the same group worth 5 per flower, as the count that follows each flower's owner", () => {
    const fields = form.sections.flatMap((s) => s.fields);
    const bottom = fields.find((f) => f.key === "flowerBottomNectarCount");
    expect(bottom?.type).toBe("counter");
    expect(bottom?.groupId).toBe("flower");
    expect(bottom?.max).toBe(4);
    expect(bottom?.scoring).toEqual({ mode: "perTally", value: 5 });
    // the old on/off toggle is gone from the form, and an old entry's value for it is ignored (T-290)
    expect(fields.some((f) => f.key === "flowerBottomNectar")).toBe(false);
  });

  it("has an owned-flower counter (no points, at most 4) in the same group", () => {
    const owned = form.sections.flatMap((s) => s.fields).find((f) => f.key === "flowerOwnedCount");
    expect(owned?.type).toBe("counter");
    expect(owned?.groupId).toBe("flower");
    expect(owned?.max).toBe(4);
    expect(owned?.scoring).toEqual({ mode: "none" });
  });

  it("scores 5 per Bottom Nectar flower, and the owned count adds nothing", () => {
    const base = defaultValues(form);
    const total = (v: Record<string, number>) => calculateScore(form, { ...base, ...v }).total;
    expect(total({ flowerBottomNectarCount: 3 }) - total({})).toBe(15);
    expect(total({ flowerOwnedCount: 4 }) - total({})).toBe(0);
  });

  it("keeps the stored value, the field and its scoring unchanged", () => {
    const f = pointerField(form);
    expect(f?.type).toBe("counter");
    expect(f?.scoring).toEqual({ mode: "perTally", value: 2 });
    // the counted total is scored like any Pollen and Nectar count: 3 counted pollen and nectar x 2 points
    const base = defaultValues(form);
    expect(calculateScore(form, { ...base, [KEY]: 3 }).total - calculateScore(form, { ...base, [KEY]: 0 }).total).toBe(6);
  });

  it("is still a valid form", () => {
    expect(checkForm(form).filter((i) => i.severity === "error")).toEqual([]);
  });
});
