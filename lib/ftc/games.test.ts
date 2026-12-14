import { describe, expect, it } from "vitest";
import { BIOBUZZ_CONFIG, BIOBUZZ_UNREALISTIC, CURRENT_FTC_GAME_ID, FTC_GAME_DEFINITIONS, FTC_GAME_ID_LIST } from "@/config/games/ftc";
import { GAME_ID_LIST } from "@/config/games";
import { ftcDocToScoutEntry } from "@/data/ftc/scouting";
import { BIOBUZZ_ENTRY_DOCS } from "@/data/ftc/fixtures";
import { BUILTIN_FORMS } from "@/lib/forms/builtin";
import { calculateScore } from "@/lib/forms/scoring";
import { checkForm } from "@/lib/forms/validate";
import { defaultValues, valueFields } from "@/lib/forms/values";
import type { FormValues } from "@/lib/forms/types";
import { DEFAULT_FTC_FORM_ID, FTC_GAME_FORMS, getFtcGamePlugin, isFtcGameId, listFtcGamePlugins } from "@/lib/ftc/games";
import * as oracle from "@/lib/ftc/oracle/biobuzz-v1";
import { getGamePlugin, isGameId } from "@/lib/games/registry";

const plugin = getFtcGamePlugin("BIOBUZZ");
const form = FTC_GAME_FORMS[DEFAULT_FTC_FORM_ID];
const oracleFields = oracle.allFields(oracle.BIOBUZZ_FORM_SCHEMA);

const phases = (s: { auto: number; teleop: number; endgame: number; total: number }) => ({ auto: s.auto, teleop: s.teleop, endgame: s.endgame, total: s.total });
const oracleScore = (values: oracle.FormValues) => oracle.calculateScore(oracle.BIOBUZZ_FORM_SCHEMA, values);

// T-043: the one intended difference from the frozen original. Bottom Nectar is no longer an on/off toggle (`flowerBottomNectar`, 5 once) but a count of owned
// flowers with it (`flowerBottomNectarCount`, 5 each), plus a no-points `flowerOwnedCount`. An original-shaped value set is translated (on = 1 flower, off = 0)
// before the generated scorers see it, which is what `readEntryValues` does for a stored old entry; everything else must still match the original.
const OLD_BOTTOM = "flowerBottomNectar";
const NEW_KEYS = ["flowerOwnedCount", "flowerBottomNectarCount"];
/** The generated form field keys for the original keys: the old toggle becomes the owned count and the Bottom Nectar count. */
const generatedKeys = (keys: string[]): string[] => keys.flatMap((k) => (k === OLD_BOTTOM ? NEW_KEYS : [k]));
// T-290: the per-robot fields (what THIS robot did) and the foul tags, added beside the original ones
const T290_KEYS = ["autoVolleys", "autoHiveBalls", "autoHiveMissed", "teleVolleys", "teleHiveBalls", "teleHiveMissed", "gardenPushes", "gardenPushedBalls", "gardenCleared", "flowerPlaced", "foulG407", "foulG410", "foulG417", "foulG418", "foulG409"];
// T-350 (owner, 2026-12-12): the original "In your Garden at the end" moves from Teleop to Endgame, right after Park (it still scores in Teleop)
const afterT350 = (keys: string[]): string[] => {
  const rest = keys.filter((k) => k !== "gardenPollenNectar");
  const park = rest.indexOf("endgamePark");
  return [...rest.slice(0, park + 1), "gardenPollenNectar", ...rest.slice(park + 1)];
};
// T-311 (owner approved, 2026-12-12): the hive cell count at the end of the match, the one scored field added since the original form
const T311_KEYS = ["hiveCellPollenNectar"];
const withoutT290 = (keys: string[]): string[] => keys.filter((k) => !T290_KEYS.includes(k) && !T311_KEYS.includes(k));
const fromOracle = (values: oracle.FormValues): oracle.FormValues => {
  const { [OLD_BOTTOM]: old, ...rest } = values;
  return old === undefined ? rest : { ...rest, flowerBottomNectarCount: old ? 1 : 0 };
};

/** A small seeded PRNG so the fuzz cases are the same on every run. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomValues(rand: () => number): oracle.FormValues {
  const v: oracle.FormValues = {};
  for (const f of oracleFields) {
    if (f.type === "counter") v[f.key] = Math.floor(rand() * 14);
    else if (f.type === "text") v[f.key] = rand() < 0.5 ? "" : "some note";
    else v[f.key] = rand() < 0.5;
  }
  return v;
}

describe("T-290: the old on/off Bottom Nectar is no longer read", () => {
  it("an entry that holds only the old key scores no Bottom Nectar, and the key is left as it was stored", () => {
    const doc = BIOBUZZ_ENTRY_DOCS.find(({ doc }) => (doc.values as Record<string, unknown> | undefined)?.[OLD_BOTTOM] === true)!.doc;
    const entry = ftcDocToScoutEntry("e", doc);
    expect(entry.values?.flowerBottomNectarCount).toBeUndefined();
    expect(entry.values?.[OLD_BOTTOM]).toBe(true);
    const withCount = calculateScore(form, fromOracle(entry.values as oracle.FormValues) as FormValues).total;
    expect(calculateScore(form, entry.values as FormValues).total).toBe(withCount - 5);
  });
});

describe("BIOBUZZ golden: stored entries score as they were stored", () => {
  for (const { name, doc } of BIOBUZZ_ENTRY_DOCS) {
    describe(name, () => {
      const stored = phases(doc.score as { auto: number; teleop: number; endgame: number; total: number });
      const entry = ftcDocToScoutEntry("e", doc);

      it("the fixture's stored score is what the frozen original scoring gives", () => {
        // an entry from before keyed values read as its typed fields, which is how the original scored it
        const raw = (doc.values ?? doc.fields) as oracle.FormValues;
        expect(oracleScore(raw)).toEqual(stored);
      });

      it("the converter exposes the values the scorers need", () => {
        expect(entry.values).toBeDefined();
        expect(entry.score).toEqual(stored);
      });

      // T-290: the app no longer reads the old on/off Bottom Nectar as a count (owner: "delete the old fields"), so these fixtures, written in the original
      // shape, are converted here; the check is that the scoring rules are unchanged
      const current = fromOracle((entry.values ?? {}) as oracle.FormValues) as FormValues;

      it("the generated game plugin reproduces it", () => {
        expect(phases(plugin.scoreValues(current))).toEqual(stored);
      });

      it("the generated match form reproduces it (the fields' own rules)", () => {
        expect(phases(calculateScore(form, current))).toEqual(stored);
      });
    });
  }
});

describe("BIOBUZZ golden: the generated scoring equals the frozen original", () => {
  it("all off and all on", () => {
    const off = oracle.defaultValuesForSchema(oracle.BIOBUZZ_FORM_SCHEMA);
    const on = Object.fromEntries(oracleFields.map((f) => [f.key, f.type === "counter" ? 5 : f.type === "text" ? "" : true]));
    for (const values of [off, on]) {
      expect(phases(plugin.scoreValues(fromOracle(values)))).toEqual(oracleScore(values));
      expect(phases(calculateScore(form, fromOracle(values) as FormValues))).toEqual(oracleScore(values));
    }
    expect(oracleScore(on).total).toBe(3 + 5 + 5 * 20 + 5 * 20 + 5 + 5 * 2 + 5 * 1 + 5);
  });

  it("300 seeded random entries, by the plugin, by the form, and by scoring the flat doc", () => {
    const rand = rng(2026);
    for (let i = 0; i < 300; i++) {
      const values = randomValues(rand);
      const expected = oracleScore(values);
      const mine = fromOracle(values);
      expect(phases(plugin.scoreValues(mine)), `plugin #${i}`).toEqual(expected);
      expect(phases(plugin.scoreDoc(mine)), `scoreDoc #${i}`).toEqual(expected);
      expect(phases(calculateScore(form, mine as FormValues)), `form #${i}`).toEqual(expected);
    }
  });

  it("has no penalty component (the sister app took penalties from the library match, not the entry)", () => {
    expect(plugin.scoreValues({ autoLeave: true, penaltyPoints: 50 })).toEqual({ auto: 3, teleop: 0, endgame: 0, total: 3 });
  });
});

describe("BIOBUZZ config matches the original form", () => {
  const def = FTC_GAME_DEFINITIONS.BIOBUZZ;
  const phaseOfSection = new Map<string, string>(def.sections.map((s) => [s.id, s.phase]));

  it("keeps the original fields in the original order, and adds the T-290 per-robot fields", () => {
    expect(withoutT290(def.fields.map((f) => f.key))).toEqual(afterT350(generatedKeys(oracleFields.map((f) => f.key))));
    expect(def.fields.map((f) => f.key).filter((k) => T290_KEYS.includes(k))).toEqual(T290_KEYS);
  });

  it("T-311: the hive cell count at the end scores 2 each in Teleop (manual TU13 Table 10-2), recorded by the tip scout", () => {
    const cell = def.fields.find((f) => f.key === "hiveCellPollenNectar");
    expect(cell?.points).toEqual({ mode: "perTally", value: 2 });
    expect(cell?.scorePhase ?? phaseOfSection.get(cell?.section ?? "")).toBe("teleop");
    expect(cell?.category).toBe("Hive");
    expect(BIOBUZZ_CONFIG.allianceRoles?.find((r) => r.id === "hive")?.fieldKeys).toContain("hiveCellPollenNectar");
  });

  it("T-290: the per-robot fields score nothing by themselves (the alliance's recorded fields carry the points)", () => {
    for (const key of T290_KEYS) expect(def.fields.find((f) => f.key === key)?.points, key).toBeUndefined();
    const byKey = new Map(def.fields.map((f) => [f.key, f]));
    expect(byKey.get("autoVolleys")).toMatchObject({ kind: "tallyList", itemLabel: "Volley", min: 0, max: 4, overrideKey: "autoHiveBalls" });
    expect(byKey.get("gardenPushes")).toMatchObject({ kind: "tallyList", itemLabel: "Push", min: 1, max: 4, overrideKey: "gardenPushedBalls" });
    expect(byKey.get("flowerPlaced")?.mapItems).toHaveLength(4);
    expect(byKey.get("autoTipHive")?.shareBy).toBe("autoVolleys");
    expect(byKey.get("teleTipHive")?.shareBy).toBe("teleVolleys");
    // T-357: the hive cell, flower and garden objectives are split by what each robot put in
    expect(byKey.get("hiveCellPollenNectar")?.shareBy).toBe("teleVolleys");
    for (const k of ["flowerOwnedCount", "flowerBottomNectarCount", "flowerPollenNectar"]) expect(byKey.get(k)?.shareBy).toBe("flowerPlaced");
    expect(byKey.get("gardenPollenNectar")?.shareBy).toBe("gardenPushes");
  });

  it("every scored field has the original points, rule and phase", () => {
    for (const f of oracleFields) {
      // Bottom Nectar is now a per-flower count (5 each) under its new key
      const mine = def.fields.find((x) => x.key === (f.key === OLD_BOTTOM ? "flowerBottomNectarCount" : f.key));
      expect(mine, f.key).toBeDefined();
      if (f.points && f.phase) {
        expect(mine?.points, f.key).toEqual({ mode: f.type === "counter" || f.key === OLD_BOTTOM ? "perTally" : "whenOn", value: f.points });
        expect(mine?.scorePhase ?? phaseOfSection.get(mine?.section ?? ""), f.key).toBe(f.phase);
      } else {
        expect(mine?.points, f.key).toBeUndefined();
      }
    }
  });

  it("value keys are flat (a field's doc path is its key) and there is no incidents list", () => {
    for (const f of def.fields) {
      expect(f.path, f.key).toBe(f.key);
      expect(f.mirrors, f.key).toBeUndefined();
    }
    expect(def.incidents).toEqual([]);
  });

  it("marks the same fields as reliability incidents", () => {
    const original = oracleFields.filter((f) => f.reliability).map((f) => f.key);
    expect(def.fields.filter((f) => f.statRoles?.includes("reliability")).map((f) => f.key)).toEqual(original);
    expect(original).toHaveLength(5);
  });

  it("carries the original unrealistic-scoring limits and primary scoring fields", () => {
    expect(BIOBUZZ_UNREALISTIC).toEqual({ autoTipHive: 3, teleTipHive: 6, flowerPollenNectar: 20, gardenPollenNectar: 40, hiveCellPollenNectar: 20 });
    const limits = Object.fromEntries(def.fields.filter((f) => f.unrealisticAbove !== undefined).map((f) => [f.key, f.unrealisticAbove]));
    // T-043: the two flower counts cannot exceed the four flowers on the field
    expect(limits).toEqual({ ...BIOBUZZ_UNREALISTIC, flowerOwnedCount: 4, flowerBottomNectarCount: 4, autoHiveBalls: 40, autoHiveMissed: 40, teleHiveBalls: 40, teleHiveMissed: 40, gardenPushedBalls: 40, gardenCleared: 40 });
    expect(def.fields.filter((f) => f.statRoles?.includes("primaryScoring")).map((f) => f.key)).toEqual(["autoTipHive", "teleTipHive"]);
    expect(def.fields.find((f) => f.key === "comments")?.statRoles).toEqual(["comments"]);
  });

  it("identifies the game as the original did", () => {
    expect(BIOBUZZ_CONFIG).toMatchObject({ id: "BIOBUZZ", label: "BIOBUZZ", year: 2026, formId: oracle.DEFAULT_FORM_ID, submittable: true });
    expect(plugin).toMatchObject({ id: "BIOBUZZ", label: "BIOBUZZ", season: 2026, formId: "biobuzz", submittable: true });
    expect(def.thresholds.difficulty).toEqual({ easyMax: 40, mediumMax: 79 });
  });
});

describe("BIOBUZZ generated form", () => {
  it("is a valid published match-scout form with the original value fields in the original order", () => {
    expect(checkForm(form).filter((i) => i.severity === "error")).toEqual([]);
    expect(form).toMatchObject({ id: "biobuzz", name: "BIOBUZZ", formType: "match-scout", version: 1, status: "published", scoringEnabled: true, origin: "built-in" });
    // the alliance role select is the one added key (the original had none); every original key keeps its place
    expect(withoutT290(valueFields(form).map((f) => f.key).filter((k) => k !== "allianceRole"))).toEqual(afterT350(generatedKeys(oracleFields.map((f) => f.key))));
  });

  it("scores by its fields' own rules (no custom scorer) and has the sticky notes panel on", () => {
    expect(form.scoring).toBeUndefined();
    expect(form.stickyNotes).toEqual({ enabled: true, defaultOpen: false });
  });

  it("has the original defaults", () => {
    const now = defaultValues(form);
    for (const [key, value] of Object.entries(fromOracle(oracle.defaultValuesForSchema(oracle.BIOBUZZ_FORM_SCHEMA)))) expect(now[key], key).toEqual(value);
    expect(now.flowerOwnedCount).toBe(0);
    expect(now.flowerBottomNectarCount).toBe(0);
    expect("flowerBottomNectar" in now).toBe(false);
  });

  it("carries the unrealistic limits and stat roles onto its fields", () => {
    const byKey = new Map(valueFields(form).map((f) => [f.key, f]));
    for (const [key, limit] of Object.entries(BIOBUZZ_UNREALISTIC)) expect(byKey.get(key)?.unrealisticAbove, key).toBe(limit);
    for (const key of NEW_KEYS) expect(byKey.get(key)?.max, key).toBe(4);
    expect(byKey.get("diedDuringMatch")?.statRoles).toEqual(["reliability", "died"]);
    expect(byKey.get("teleTipHive")?.statRoles).toEqual(["primaryScoring"]);
  });

  it("puts teleop's fields in the Hive, Garden and Flower groups, side by side (T-290)", () => {
    const teleop = form.sections.find((s) => s.id === "teleop");
    expect(teleop?.groups?.map((g) => g.id)).toEqual(["hive", "garden", "flower"]);
    expect(Object.fromEntries((teleop?.fields ?? []).map((f) => [f.key, f.groupId]))).toEqual({ teleTipHive: "hive", teleVolleys: "hive", teleHiveBalls: "hive", teleHiveMissed: "hive", gardenPushes: "garden", gardenPushedBalls: "garden", gardenCleared: "garden", flowerPlaced: "flower", flowerOwnedCount: "flower", flowerBottomNectarCount: "flower", flowerPollenNectar: "flower" });
  });

  it("is production's form except the two end-of-match counts, which sit in Endgame and still score in Teleop (T-350)", () => {
    const keysOf = (id: string) => (form.sections.find((s) => s.id === id)?.fields ?? []).map((f) => f.key);
    expect(keysOf("endgame")).toEqual(["endgamePark", "hiveCellPollenNectar", "gardenPollenNectar"]);
    expect(keysOf("teleop")).toContain("teleHiveBalls");
    expect(keysOf("autonomous")).toContain("autoHiveBalls");
    const labels = Object.fromEntries(form.sections.flatMap((s) => s.fields).map((f) => [f.key, f.label]));
    expect(labels.hiveCellPollenNectar).toBe("In your Hive cell at the end");
    expect(labels.gardenPollenNectar).toBe("In your Garden at the end");
    expect(labels.teleHiveBalls).toBe("Balls into the Hive (if you counted them)");
    // the points stay in Teleop: 3 in the hive cell (2 each) and 4 in the garden (1 each)
    expect(calculateScore(form, { hiveCellPollenNectar: 3, gardenPollenNectar: 4 } as FormValues)).toMatchObject({ teleop: 10, endgame: 0, total: 10 });
  });
});

describe("BIOBUZZ is scoped to the FTC program", () => {
  it("is in the FTC registry and only there", () => {
    expect(FTC_GAME_ID_LIST).toEqual(["BIOBUZZ"]);
    expect(CURRENT_FTC_GAME_ID).toBe("BIOBUZZ");
    expect(isFtcGameId("BIOBUZZ")).toBe(true);
    expect(isFtcGameId("REBUILT")).toBe(false);
    expect(listFtcGamePlugins().map((p) => p.id)).toEqual(["BIOBUZZ"]);
  });

  it("the default program's game lists, registry and built-in forms do not know it", () => {
    expect([...GAME_ID_LIST]).not.toContain("BIOBUZZ");
    expect(isGameId("BIOBUZZ")).toBe(false);
    expect(getGamePlugin("BIOBUZZ" as never)).toBeUndefined();
    expect(Object.keys(BUILTIN_FORMS)).not.toContain("biobuzz");
  });
});
