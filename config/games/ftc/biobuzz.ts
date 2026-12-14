import type { GameField, GameFieldPoints, PointTableGameDefinition } from "@/config/games/definition";
import { rescoutBoolean, rescoutNumber, rescoutSum } from "@/config/games/shared";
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

const counter = (key: string, label: string, points: number, section: string, category: string, extra: { group?: string; unrealisticAbove: number; max?: number; statRoles?: readonly StatRole[]; alliancePointers?: AlliancePointers; shareBy?: string }): GameField =>
  field({ key, kind: "counter", label, section, category, points: perTally(points), ...extra });

const incident = (key: string, label: string, statRoles: readonly StatRole[] = []): GameField =>
  field({ key, kind: "toggle", label, section: "general", category: "Incidents", ...(statRoles.length > 0 ? { statRoles } : {}) });

const foul = (key: string, label: string): GameField => field({ key, kind: "toggle", label, section: "general", category: "Fouls" });

/** T-290: one tap per volley into the hive, counted as 4 (the most a robot may hold, G407) until the scout lowers it. */
const volleys = (key: string, section: string, group: string | undefined, overrideKey: string): GameField =>
  field({ key, kind: "tallyList", label: "Volleys into the Hive", section, category: "Hive", ...(group ? { group } : {}), itemLabel: "Volley", min: 0, max: 4, overrideKey, helpText: "Tap once per volley; it counts 4, lower it when fewer went in." });

const hiveBalls = (key: string, section: string, group: string | undefined): GameField =>
  field({ key, kind: "counter", label: "Balls into the Hive (if you counted them)", section, category: "Hive", ...(group ? { group } : {}), helpText: "Above 0, this replaces the volleys' total.", unrealisticAbove: 40 });

// T-385 (owner, 2026-12-14): under the hive counters, the pollen and nectar this robot launched at its hive that did NOT go in. No points; a record of misses.
const hiveMissed = (key: string, section: string, group: string | undefined): GameField =>
  field({ key, kind: "counter", label: "Pollen and nectar missed", section, category: "Hive", ...(group ? { group } : {}), helpText: "Launched at your Hive but did not go in.", unrealisticAbove: 40 });

/**
 * T-290: where the four flowers are, as the audience sees the field (x left to right, y from the rear wall to the audience wall; manual TU13, Figure 9-2): one
 * on each wall, a pinwheel. Numbered clockwise from the rear wall, so every scout's "Flower 2" is the same flower whatever their seat.
 */
export const BIOBUZZ_FLOWER_SPOTS = [
  { x: 1 / 3, y: 0 },
  { x: 1, y: 1 / 3 },
  { x: 2 / 3, y: 1 },
  { x: 0, y: 2 / 3 },
] as const;

/** For orientation: the alliance areas (red on the audience's left), the gardens and loading zones, and the hive in the middle (Figure 9-2). */
export const BIOBUZZ_MAP_LANDMARKS = [
  { x: -0.19, y: 0.16, w: 0.16, h: 0.68, tone: "red", label: "Red drivers" },
  { x: 1.03, y: 0.16, w: 0.16, h: 0.68, tone: "blue", label: "Blue drivers" },
  { x: 0, y: 0.97, w: 0.16, h: 0.03, tone: "red", label: "Red garden" },
  { x: 0.84, y: 0, w: 0.16, h: 0.03, tone: "blue", label: "Blue garden" },
  { x: 0, y: 0.16, w: 0.08, h: 0.16, tone: "red", label: "Red loading zone" },
  { x: 0.92, y: 0.68, w: 0.08, h: 0.16, tone: "blue", label: "Blue loading zone" },
  { x: 0.36, y: 0.38, w: 0.28, h: 0.24, tone: "neutral", label: "Hive" },
] as const;

/** The values an auto-flag raises "unrealistic scoring" above (the sister app's `BIOBUZZ_UNREALISTIC`). */
export const BIOBUZZ_UNREALISTIC = { autoTipHive: 3, teleTipHive: 6, flowerPollenNectar: 20, gardenPollenNectar: 40, hiveCellPollenNectar: 20 } as const;

/**
 * T-303: a flower's scoring volume (between its top and middle rings) holds 7 elements when full: the manual's Figure 10-5 (TU13) counts 7 inside in its
 * cases D, G and H; anything below the bottom ring does not count. The end-of-match fill gauge runs 0 to 7 (the counter still takes any number).
 */
export const BIOBUZZ_FLOWER_FULL = 7;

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
        { id: "garden", title: "Garden" },
        { id: "flower", title: "Flower" },
      ],
    },
    { id: "endgame", title: "Endgame", phase: "endgame" },
    { id: "general", title: "General", phase: "misc" },
  ],

  fields: [
    // --- autonomous ---
    toggle("autoLeave", "Leave", 3, "autonomous", "Leave"),
    toggle("autoPark", "Park", 5, "autonomous", "Park"),
    counter("autoTipHive", "Tip Hive", 20, "autonomous", "Hive", { unrealisticAbove: BIOBUZZ_UNREALISTIC.autoTipHive, statRoles: ["primaryScoring"], shareBy: "autoVolleys" }),
    // T-290: what THIS robot launched into its hive, one tap per volley (4 by default, the G407 carrying limit), and the exact count when the scout has one
    volleys("autoVolleys", "autonomous", undefined, "autoHiveBalls"),
    hiveBalls("autoHiveBalls", "autonomous", undefined),
    hiveMissed("autoHiveMissed", "autonomous", undefined),

    // --- teleop: Hive, then Garden, then the Flower map, so the tap controls sit together ---
    counter("teleTipHive", "Tip Hive", 20, "teleop", "Hive", { group: "hive", unrealisticAbove: BIOBUZZ_UNREALISTIC.teleTipHive, statRoles: ["primaryScoring"], shareBy: "teleVolleys" }),
    volleys("teleVolleys", "teleop", "hive", "teleHiveBalls"),
    hiveBalls("teleHiveBalls", "teleop", "hive"),
    hiveMissed("teleHiveMissed", "teleop", "hive"),
    // T-290: this robot's pushes into its garden (each 1 to 4: herding counts as CONTROL, G407), the exact count when the scout has one, and what it cleared out
    // of the opponent's garden (defense). The alliance's garden count at the end stays with the second scout (`gardenPollenNectar`).
    field({ key: "gardenPushes", kind: "tallyList", label: "Pushes into the Garden", section: "teleop", category: "Garden", group: "garden", itemLabel: "Push", min: 1, max: 4, overrideKey: "gardenPushedBalls", helpText: "Tap once per push; it counts 4, lower it when fewer went in." }),
    field({ key: "gardenPushedBalls", kind: "counter", label: "Balls pushed in (if you counted them)", section: "teleop", category: "Garden", group: "garden", helpText: "Above 0, this replaces the pushes' total.", unrealisticAbove: BIOBUZZ_UNREALISTIC.gardenPollenNectar }),
    field({ key: "gardenCleared", kind: "counter", label: "Cleared from the opponent's Garden", section: "teleop", category: "Garden", group: "garden", unrealisticAbove: BIOBUZZ_UNREALISTIC.gardenPollenNectar }),
    // T-290: the overhead map: what this robot put in each flower (every scout), with the alliance's end-of-match record of each flower in the same panel
    field({ key: "flowerPlaced", kind: "fieldMap", label: "Flowers", section: "teleop", category: "Flower", group: "flower", itemLabel: "Flower", mapItems: BIOBUZZ_FLOWER_SPOTS, mapLandmarks: BIOBUZZ_MAP_LANDMARKS }),
    // T-043: Bottom Nectar is worth 5 for EACH flower the scouted alliance owns that has it. `flowerOwnedCount` is how many flowers the alliance owns (no points).
    // T-290 (owner, 2026-12-11: "delete the old fields, we have nothing important"): an entry stored with the old on/off `flowerBottomNectar` is no longer read as
    // a count; the key is ignored.
    // T-357: the flower and garden objectives are split between the alliance's robots by what each put in (`shareBy`), like the hive tips
    field({ key: "flowerOwnedCount", kind: "counter", label: "Flowers Owned", section: "teleop", category: "Flower", group: "flower", max: BIOBUZZ_FLOWERS, unrealisticAbove: BIOBUZZ_FLOWERS, shareBy: "flowerPlaced" }),
    counter("flowerBottomNectarCount", "Bottom Nectar", 5, "teleop", "Flower", { group: "flower", max: BIOBUZZ_FLOWERS, unrealisticAbove: BIOBUZZ_FLOWERS, shareBy: "flowerPlaced" }),
    counter("flowerPollenNectar", "Pollen and Nectar", 2, "teleop", "Flower", {
      group: "flower",
      shareBy: "flowerPlaced",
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
        // T-303 / T-307 (owner, 2026-12-12): a fill gauge per flower, and the end-of-match record shown in Endgame (the fields stay in Teleop)
        fillMax: BIOBUZZ_FLOWER_FULL,
        endSection: "endgame",
      },
    }),

    // --- endgame ---
    toggle("endgamePark", "Park", 5, "endgame", "Park"),
    // T-350 (owner, 2026-12-12, after checking 6b34060): the form is production's again, except the two end-of-match counts, which move here from Teleoperated.
    // Their points still count in Teleop (`scorePhase`), as the manual and every stored entry have them.
    // T-311 (owner approved, 2026-12-12): POLLEN and NECTAR left in the alliance's upward-facing hive CELL at the end of the match, 2 each, TELEOP only
    // (manual TU13 section 10.5, Table 10-2). An alliance count, recorded by the tip scout with the hive tips (allianceRoles "hive"; owner, 2026-12-12).
    field({ key: "hiveCellPollenNectar", kind: "counter", label: "In your Hive cell at the end", section: "endgame", scorePhase: "teleop", category: "Hive", points: perTally(2), helpText: "Pollen and nectar left in your alliance's upward-facing cell once everything stops.", unrealisticAbove: BIOBUZZ_UNREALISTIC.hiveCellPollenNectar, shareBy: "teleVolleys" }),
    field({ key: "gardenPollenNectar", kind: "counter", label: "In your Garden at the end", section: "endgame", scorePhase: "teleop", category: "Garden", points: perTally(1), unrealisticAbove: BIOBUZZ_UNREALISTIC.gardenPollenNectar, shareBy: "gardenPushes" }),

    // --- general: incidents (yes/no, no points), then the comments ---
    incident("diedDuringMatch", "Died During Match", ["reliability", "died"]),
    incident("neverStartedMatch", "Never Started Match", ["reliability", "neverStarted"]),
    incident("disabledByFtc", "Disabled by FTC", ["reliability", "disabled"]),
    incident("recoveredFromFreeze", "Recovered from Freeze", ["reliability", "recoveredFromFreeze"]),
    incident("tippedOver", "Tipped Over", ["reliability"]),
    incident("yellowCard", "Yellow Card"),
    incident("redCard", "Red Card"),
    // T-290: one tap per foul seen, by rule (no points: the foul points go to the opponent and come from the official results)
    foul("foulG407", "Held more than 4 (G407)"),
    foul("foulG410", "Nectar in a Flower before 1:00 (G410)"),
    foul("foulG417", "Interfered with the Hive (G417)"),
    foul("foulG418", "Interfered with a Flower (G418)"),
    foul("foulG409", "Caught balls from a tipping Hive (G409)"),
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
   * What the ALLIANCE scores is recorded by one scout per alliance (see `lib/forms/alliance-role.ts`), so it is never counted twice. T-290 (owner, 2026-12-11):
   * the tip scout records the hive tips (auto and teleop); the second scout records the end-of-match state: each flower's owner, contents and bottom nectar
   * (in the field map panel) and the garden count. T-311: the tip scout also records what is left in the hive cell at the end. Both scouts record their own robot's volleys, pushes, flower placements and fouls. The role ids stay
   * "hive" and "garden" so stored entries and assignments keep their meaning. The other role's fields are stored absent.
   */
  allianceRoles: [
    { id: "hive", label: "Hive tips and Hive cell at the end", fieldKeys: ["autoTipHive", "teleTipHive", "hiveCellPollenNectar"] },
    { id: "garden", label: "Flowers and Garden at the end", fieldKeys: ["flowerOwnedCount", "flowerBottomNectarCount", "flowerPollenNectar", "gardenPollenNectar"] },
  ],

  /**
   * The Robot Radar. Auto and Endgame are the robot's own points (Leave and Park out of 8, Park out of 5). T-290: Hive, Flower and Garden are what THIS robot
   * did (balls launched into the hive, elements placed in flowers, balls pushed into the garden), each relative to the best team. Reliability is the share of
   * matches with none of the reliability incidents (died, never started, disabled, ...). No Agility axis (no lead-scout skill rating for this program), no climb.
   */
  radar: {
    axes: [
      { key: "auto", label: "Auto", full: "Auto (Leave and Park)", help: "Average autonomous Leave and Park points, out of 8.", metric: { kind: "points", fieldKeys: ["autoLeave", "autoPark"], scale: { max: 8 } } },
      { key: "hive", label: "Hive", full: "Balls into the Hive", help: "Average balls this robot launched into its hive (auto and teleop), relative to the best team.", metric: { kind: "count", fieldKeys: ["autoVolleys", "teleVolleys"], scale: "best" } },
      { key: "flower", label: "Flower", full: "Flower placements", help: "Average elements this robot placed in flowers, relative to the best team.", metric: { kind: "count", fieldKeys: ["flowerPlaced"], scale: "best" } },
      { key: "garden", label: "Garden", full: "Balls pushed into the Garden", help: "Average balls this robot pushed into its garden, relative to the best team.", metric: { kind: "count", fieldKeys: ["gardenPushes"], scale: "best" } },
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
    // T-386: balls counted by hand weigh the same as the same balls tapped as volleys
    { ...rescoutSum("autoVolleys", "Auto Hive (balls)"), overrideKey: "autoHiveBalls" },
    { ...rescoutSum("teleVolleys", "Teleop Hive (balls)"), overrideKey: "teleHiveBalls" },
    rescoutSum("flowerPlaced", "Flower placements"),
    { ...rescoutSum("gardenPushes", "Garden pushes (balls)"), overrideKey: "gardenPushedBalls" },
    rescoutNumber("gardenCleared", "Cleared from opponent Garden"),
    { ...rescoutNumber("teleTipHive", "Teleop Tip Hive"), skipWhenAbsent: true },
    { ...rescoutNumber("flowerOwnedCount", "Flowers Owned"), skipWhenAbsent: true },
    { ...rescoutNumber("flowerBottomNectarCount", "Bottom Nectar"), skipWhenAbsent: true },
    { ...rescoutNumber("flowerPollenNectar", "Flower Pollen and Nectar"), skipWhenAbsent: true },
    { ...rescoutNumber("gardenPollenNectar", "Garden Pollen and Nectar"), skipWhenAbsent: true },
    { ...rescoutNumber("hiveCellPollenNectar", "Hive Cell Pollen and Nectar"), skipWhenAbsent: true },
    rescoutBoolean("endgamePark", "Endgame Park"),
    rescoutBoolean("diedDuringMatch", "Died During Match", 0.1),
    rescoutBoolean("neverStartedMatch", "Never Started Match", 0.1),
    rescoutBoolean("disabledByFtc", "Disabled by FTC", 0.1),
    rescoutBoolean("recoveredFromFreeze", "Recovered from Freeze", 0.1),
    rescoutBoolean("tippedOver", "Tipped Over", 0.1),
    rescoutBoolean("yellowCard", "Yellow Card", 0.1),
    rescoutBoolean("redCard", "Red Card", 0.1),
    rescoutBoolean("foulG407", "Foul G407", 0.1),
    rescoutBoolean("foulG410", "Foul G410", 0.1),
    rescoutBoolean("foulG417", "Foul G417", 0.1),
    rescoutBoolean("foulG418", "Foul G418", 0.1),
    rescoutBoolean("foulG409", "Foul G409", 0.1),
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
      { key: "hiveCellPollenNectar", label: "Hive Cell Pollen and Nectar", tolerance: 1 },
      { key: "gardenCleared", label: "Cleared from opponent Garden", tolerance: 1 },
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
    formDescription: "The 2026 BIOBUZZ season's match scouting form: each robot's hive volleys, garden pushes and flower placements, the alliance's tips and end-of-match state, parking, fouls and incident flags.",
    startingPositionPlaceholder: "",
    notesPlaceholder: "Anything notable — robot issues, standout driving, penalties...",
    penaltyHelp: "",
  },
} as const satisfies PointTableGameDefinition<"BIOBUZZ">;

export type BiobuzzConfig = typeof BIOBUZZ_CONFIG;
