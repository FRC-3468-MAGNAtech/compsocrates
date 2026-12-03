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
    expect(f?.alliancePointers).toEqual({ items: 4, itemLabel: "Flower", label: "Flower scoring pointers", toggleKey: "flowerBottomNectar" });
  });

  it("names Bottom Nectar, a toggle of the same group, as the toggle that follows each flower's owner", () => {
    const toggle = form.sections.flatMap((s) => s.fields).find((f) => f.key === "flowerBottomNectar");
    expect(toggle?.type).toBe("toggle");
    expect(toggle?.groupId).toBe("flower");
    expect(toggle?.scoring).toEqual({ mode: "whenOn", value: 5 });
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
