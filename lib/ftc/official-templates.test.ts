import { describe, expect, it } from "vitest";
import { officialTemplates } from "@/lib/templates/official";
import { buildTemplateContent } from "@/lib/templates/build";
import { FTC_BUILTIN_FORMS, FTC_GAME_FORMS } from "@/lib/ftc/games";

// T-007: the official templates a platform owner seeds are the program's own. The default program keeps its games and the six non-match forms.
describe("official templates per program", () => {
  it("FTC ships its own match scout form, the blank starter and its own six team forms (T-196), nothing of the default program's games", () => {
    const all = officialTemplates("ftc");
    expect(all.map((t) => t.id)).toEqual(["official-biobuzz", "official-blank", "official-lead-scout", "official-match-strategy", "official-drive-reflection", "official-pit-scout", "official-team-strategy", "official-helper"]);
    expect(all[0].content.name).toBe("BIOBUZZ Match Scout");
    expect(all[0].content.tags).toEqual(["biobuzz", "2026", "match scout", "official"]);
    // Each team-form template is built from FTC's own built-in form of that type, not the default program's.
    for (const type of ["lead-scout", "match-strategy", "drive-reflection", "pit-scout", "team-strategy", "helper"]) {
      const own = Object.values(FTC_BUILTIN_FORMS).find((f) => f.formType === type)!;
      expect(all.find((t) => t.id === `official-${type}`)!.content.description).toBe(own.description);
    }
  });

  it("the default program's list is unchanged (no argument and the explicit program give the same list)", () => {
    expect(officialTemplates("frc").map((t) => t.id)).toEqual(officialTemplates().map((t) => t.id));
    expect(officialTemplates().map((t) => t.id).slice(0, 4)).toEqual(["official-rebuilt", "official-reefscape", "official-charged-up", "official-blank"]);
  });

  it("the BIOBUZZ form is a valid template: its flower pointers (owned count and per-flower detail keys) pass the strict form check", () => {
    for (const form of Object.values(FTC_GAME_FORMS)) {
      const r = buildTemplateContent({ form, name: "x" });
      expect(r.ok, r.ok ? "" : r.errors.join("; ")).toBe(true);
    }
    const text = JSON.stringify(Object.values(FTC_GAME_FORMS));
    expect(text).toContain('"ownedKey":"flowerOwnedCount"');
    expect(text).toContain('"detailKeys":{"owner":"flowerOwner","count":"flowerPollen","toggle":"flowerBottom"}');
  });
});
