import type { GameField, GameFieldPoints, PointTableGameDefinition } from "@/config/games/definition";
import { rescoutBoolean, rescoutNumber } from "@/config/games/shared";
import type { AlliancePointers, StatRole } from "@/lib/forms/types";

/**
 * BIOBUZZ (FTC 2026), a pure point table: the plugin (`lib/games/point-table.ts`) and the match form (`lib/forms/game-form.ts`) are generated from this
 * entry by `lib/ftc/games.ts`. Scoring has no cross-field logic (toggles and tallies per phase), so no hand-written plugin is needed.
 *
 * Ported from the sister app's built-in form (its `lib/forms/builtin.ts`, with the frozen pre-form-builder original `lib/forms/fixtures/biobuzz-v1.ts` as
 * the scoring oracle). Everything an existing entry depends on is kept exactly:
 *  - the form id `biobuzz` and the value keys (`autoLeave`, `teleTipHive`, `diedDuringMatch` ...). Stored entries (`programs/ftc/scoutEntries`) are
 *    flat: the incident checkboxes are plain boolean keys, not an `incidents` list, so they are toggle fields here with no `incidents` entry;
 *  - the points per field and the phase each scores in (a counter is `value x tally`, a toggle is `value` when on);
 *  - the "unrealistic above" limits the auto-flag rules read, the reliability stat roles and the `primaryScoring` fields.
 * The sister app had no rescout comparison and no penalty points on an entry (accuracy takes penalties from the library match). The re-scout comparison and the
 * verification metrics are new here (T-125); penalty points are still not configured.
 *
 * Not carried: the sister app's checkbox field type for incidents (a toggle tile here; the stored value is the same boolean).
 */

const perTally = (value: number): GameFieldPoints => ({ mode: "perTally", value });
const whenOn = (value: number): GameFieldPoints => ({ mode: "whenOn", value });

/** Flat keys: a field's doc path is its own key. */
const field = (f: Omit<GameField, "path">): GameField => ({ path: f.key, ...f });

const toggle = (key: string, label: string, points: number, section: string, category: string, group?: string): GameField =>
  field({ key, kind: "toggle", label, section, category, points: whenOn(points), ...(group ? { group } : {}) });

const counter = (key: string, label: string, points: number, section: string, category: string, extra: { group?: string; unrealisticAbove: number; max?: number; statRoles?: readonly StatRole[]; alliancePointers?: AlliancePointers }): GameField =>
  field({ key, kind: "counter", label, section, category, points: perTally(points), ...extra });

const incident = (key: string, label: string, statRoles: readonly StatRole[] = []): GameField =>
  field({ key, kind: "toggle", label, section: "general", category: "Incidents", ...(statRoles.length > 0 ? { statRoles } : {}) });

/** The values an auto-flag raises "unrealistic scoring" above (the sister app's `BIOBUZZ_UNREALISTIC`). */
export const BIOBUZZ_UNREALISTIC = { autoTipHive: 3, teleTipHive: 6, flowerPollenNectar: 20, gardenPollenNectar: 40 } as const;

/** There are four flowers on the field: neither the owned-flower count nor the Bottom Nectar count can exceed it (T-043). */
export const BIOBUZZ_FLOWERS = 4;

export const BIOBUZZ_CONFIG = {
  id: "BIOBUZZ",
  label: "BIOBUZZ",
  year: 2026,
  submittable: true,
  formId: "biobuzz",

  sections: [
    { id: "pre-match", title: "Pre-Match", phase: "prematch" },
    { id: "autonomous", title: "Autonomous", phase: "auto" },
    {
      id: "teleop",
      title: "Teleoperated",
      phase: "teleop",
      groups: [
        { id: "hive", title: "Hive" },
        { id: "flower", title: "Flower" },
        { id: "garden", title: "Garden" },
      ],
    },
    { id: "endgame", title: "Endgame", phase: "endgame" },
    { id: "general", title: "General", phase: "misc" },
  ],

  fields: [
    // --- autonomous ---
    toggle("autoLeave", "Leave", 3, "autonomous", "Leave"),
    toggle("autoPark", "Park", 5, "autonomous", "Park"),
    counter("autoTipHive", "Tip Hive", 20, "autonomous", "Hive", { unrealisticAbove: BIOBUZZ_UNREALISTIC.autoTipHive, statRoles: ["primaryScoring"] }),

    // --- teleop ---
    counter("teleTipHive", "Tip Hive", 20, "teleop", "Hive", { group: "hive", unrealisticAbove: BIOBUZZ_UNREALISTIC.teleTipHive, statRoles: ["primaryScoring"] }),
    // T-043: Bottom Nectar is worth 5 for EACH flower the scouted alliance owns that has it (before: one on/off toggle worth 5 once; an old entry's `true` is read as
    // a count of 1 by `data/ftc/legacy-values.ts`, so it keeps scoring 5). `flowerOwnedCount` is how many flowers the alliance owns (no points).
    field({ key: "flowerOwnedCount", kind: "counter", label: "Flowers Owned", section: "teleop", category: "Flower", group: "flower", max: BIOBUZZ_FLOWERS, unrealisticAbove: BIOBUZZ_FLOWERS }),
    counter("flowerBottomNectarCount", "Bottom Nectar", 5, "teleop", "Flower", { group: "flower", max: BIOBUZZ_FLOWERS, unrealisticAbove: BIOBUZZ_FLOWERS }),
    counter("flowerPollenNectar", "Pollen and Nectar", 2, "teleop", "Flower", {
      group: "flower",
      unrealisticAbove: BIOBUZZ_UNREALISTIC.flowerPollenNectar,
      // T-043: the scout may record it per flower (1 to 4) with the owning alliance; only flowers owned by the scouted alliance add to this total, to the owned count
      // and (through each flower's own Bottom Nectar toggle) to the Bottom Nectar count. An entry submitted in pointers mode also stores each flower's owner, pollen and Bottom Nectar.
      alliancePointers: {
        items: BIOBUZZ_FLOWERS,
        itemLabel: "Flower",
        label: "Flower scoring pointers",
        toggleKey: "flowerBottomNectarCount",
        ownedKey: "flowerOwnedCount",
        detailKeys: { owner: "flowerOwner", count: "flowerPollen", toggle: "flowerBottom" },
      },
    }),
    counter("gardenPollenNectar", "Pollen and Nectar", 1, "teleop", "Garden", { group: "garden", unrealisticAbove: BIOBUZZ_UNREALISTIC.gardenPollenNectar }),

    // --- endgame ---
    toggle("endgamePark", "Park", 5, "endgame", "Park"),

    // --- general: incidents (yes/no, no points), then the comments ---
    incident("diedDuringMatch", "Died During Match", ["reliability", "died"]),
    incident("neverStartedMatch", "Never Started Match", ["reliability", "neverStarted"]),
    incident("disabledByFtc", "Disabled by FTC", ["reliability", "disabled"]),
    incident("recoveredFromFreeze", "Recovered from Freeze", ["reliability", "recoveredFromFreeze"]),
    incident("tippedOver", "Tipped Over", ["reliability"]),
    incident("yellowCard", "Yellow Card"),
    incident("redCard", "Red Card"),
    field({
      key: "comments",
      kind: "textarea",
      label: "Comments",
      section: "general",
      category: "Comments",
      placeholder: "Anything notable — robot issues, standout driving, penalties...",
      statRoles: ["comments"],
    }),
  ],

  /**
   * Hive, Flower and Garden are scored by the alliance, so only one scout per alliance records each (see `lib/forms/alliance-role.ts`). Two scouts, two roles:
   * the Hive scout records Tip Hive (auto and teleop) and Flower; the Garden scout records Garden (owner decision 2026-12-05, T-066: Flower moved from the
   * Garden scout to the Hive scout). The other role's fields are stored absent. Entries stored before the move keep their values: a present value always counts.
   */
  allianceRoles: [
    { id: "hive", label: "Hive", fieldKeys: ["autoTipHive", "teleTipHive", "flowerOwnedCount", "flowerBottomNectarCount", "flowerPollenNectar"] },
    { id: "garden", label: "Garden", fieldKeys: ["gardenPollenNectar"] },
  ],

  /**
   * The Robot Radar: five axes from the fields above. Auto and Endgame are the robot's own points (Leave and Park out of 8, Park out of 5). Hive (with Flower) and
   * Garden are ALLIANCE objectives (one scout per alliance records them): each is the mean over the entries that recorded it, relative to the best team,
   * and labelled as an alliance stat. Reliability is the share of matches with none of the reliability incidents (died, never started, disabled, ...).
   * There is no Agility axis (no lead-scout skill rating exists for this program) and no climb box plot (no climb).
   */
  radar: {
    axes: [
      { key: "auto", label: "Auto", full: "Auto (Leave and Park)", help: "Average autonomous Leave and Park points, out of 8.", metric: { kind: "points", fieldKeys: ["autoLeave", "autoPark"], scale: { max: 8 } } },
      { key: "hive", label: "Hive", full: "Hive and Flower points", help: "Average Tip Hive and Flower points of the alliance, over the matches where they were recorded, relative to the best team.", alliance: true, metric: { kind: "points", fieldKeys: ["autoTipHive", "teleTipHive", "flowerBottomNectarCount", "flowerPollenNectar"], scale: "best" } },
      { key: "garden", label: "Garden", full: "Garden points", help: "Average Garden points of the alliance, over the matches where they were recorded, relative to the best team.", alliance: true, metric: { kind: "points", fieldKeys: ["gardenPollenNectar"], scale: "best" } },
      { key: "reliability", label: "Reliability", full: "Reliability", help: "Share of matches with no died, never started, disabled, recovered-from-freeze or tipped-over incident.", metric: { kind: "clean" } },
      { key: "endgame", label: "Endgame", full: "Endgame Park", help: "How often the robot parked in the endgame, scaled to 10.", metric: { kind: "points", fieldKeys: ["endgamePark"], scale: { max: 5 } } },
    ],
  },

  /** Stored entries carry their incidents as the flat boolean fields above. */
  incidents: [],

  /**
   * T-125: the line-by-line comparison of a live entry against its re-scout (Accuracy Compare, the critical flag). Counts and yes/no fields weigh 1 each; the seven
   * incident checkboxes weigh 0.1 each (0.7 together, about what REBUILT's one incident list weighs). The alliance objectives (Hive, Flower, Garden) are recorded by
   * one scout per alliance, so they are skipped when the live entry never recorded them. Weights are data and can be tuned here.
   */
  rescoutFields: [
    rescoutBoolean("autoLeave", "Auto Leave"),
    rescoutBoolean("autoPark", "Auto Park"),
    { ...rescoutNumber("autoTipHive", "Auto Tip Hive"), skipWhenAbsent: true },
    { ...rescoutNumber("teleTipHive", "Teleop Tip Hive"), skipWhenAbsent: true },
    { ...rescoutNumber("flowerOwnedCount", "Flowers Owned"), skipWhenAbsent: true },
    { ...rescoutNumber("flowerBottomNectarCount", "Bottom Nectar"), skipWhenAbsent: true },
    { ...rescoutNumber("flowerPollenNectar", "Flower Pollen and Nectar"), skipWhenAbsent: true },
    { ...rescoutNumber("gardenPollenNectar", "Garden Pollen and Nectar"), skipWhenAbsent: true },
    rescoutBoolean("endgamePark", "Endgame Park"),
    rescoutBoolean("diedDuringMatch", "Died During Match", 0.1),
    rescoutBoolean("neverStartedMatch", "Never Started Match", 0.1),
    rescoutBoolean("disabledByFtc", "Disabled by FTC", 0.1),
    rescoutBoolean("recoveredFromFreeze", "Recovered from Freeze", 0.1),
    rescoutBoolean("tippedOver", "Tipped Over", 0.1),
    rescoutBoolean("yellowCard", "Yellow Card", 0.1),
    rescoutBoolean("redCard", "Red Card", 0.1),
  ],

  /**
   * T-125: the lead-versus-junior check (the Accuracy Verification page does not show it for this program, which has no lead match log, but the plugin's `verify` must
   * name this game's fields, not REBUILT's). Counts may differ by 1; every yes/no field and incident must match.
   */
  verification: {
    metrics: [
      { key: "autoTipHive", label: "Auto Tip Hive", tolerance: 1 },
      { key: "teleTipHive", label: "Teleop Tip Hive", tolerance: 1 },
      { key: "flowerOwnedCount", label: "Flowers Owned", tolerance: 1 },
      { key: "flowerBottomNectarCount", label: "Bottom Nectar", tolerance: 1 },
      { key: "flowerPollenNectar", label: "Flower Pollen and Nectar", tolerance: 1 },
      { key: "gardenPollenNectar", label: "Garden Pollen and Nectar", tolerance: 1 },
      { key: "autoLeave", label: "Auto Leave", tolerance: 0 },
      { key: "autoPark", label: "Auto Park", tolerance: 0 },
      { key: "endgamePark", label: "Endgame Park", tolerance: 0 },
      { key: "diedDuringMatch", label: "Died During Match", tolerance: 0 },
      { key: "neverStartedMatch", label: "Never Started Match", tolerance: 0 },
      { key: "disabledByFtc", label: "Disabled by FTC", tolerance: 0 },
      { key: "recoveredFromFreeze", label: "Recovered from Freeze", tolerance: 0 },
      { key: "tippedOver", label: "Tipped Over", tolerance: 0 },
      { key: "yellowCard", label: "Yellow Card", tolerance: 0 },
      { key: "redCard", label: "Red Card", tolerance: 0 },
    ],
  },

  /**
   * T-007: Match Prediction. No starting position is recorded and no points scale for a role has been chosen, so Start and Role are off; the success measure is
   * the Endgame Park share ("Park %"). Hive, Flower and Garden are alliance objectives (`allianceRoles`): the page shows them per alliance, not in a robot's estimate.
   */
  prediction: { startingPosition: false, role: false, success: { label: "Park %", fieldKeys: ["endgamePark"] } },

  /** The sister app's practice difficulty cut-offs (`lib/difficulty.ts`): an alliance scoring up to 40 is easy, up to 79 medium. */
  thresholds: { difficulty: { easyMax: 40, mediumMax: 79 } },
  strings: {
    formDescription: "The 2026 BIOBUZZ season's match scouting form: Hive, Flower and Garden scoring, parking, and incident flags.",
    startingPositionPlaceholder: "",
    notesPlaceholder: "Anything notable — robot issues, standout driving, penalties...",
    penaltyHelp: "",
  },
} as const satisfies PointTableGameDefinition<"BIOBUZZ">;

export type BiobuzzConfig = typeof BIOBUZZ_CONFIG;
