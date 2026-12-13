// P21: Form schema v2 — the complete, versioned, serializable definition of a scouting form. It drives everything:
// the scout form UI, scoring, validation, Match Analytics columns, team stats, CSV export/import, practice scouting
// and rescoring. Nothing outside the game definitions (config/games/*) names a game element.
//
// Types only; the zod validator is lib/forms/validate.ts, and `Form` here is exactly what that validator produces.

/**
 * What a form is for (P27). `match-scout` is the original game form. The others are the team's other forms, saved in
 * `formEntries` rather than `scoutEntries`; which system fields each one must carry is `REQUIRED_SYSTEM_FIELDS`. `custom` is any other form
 * an admin makes in the builder.
 */
export const FORM_TYPES = ["match-scout", "lead-scout", "pit-scout", "team-strategy", "match-strategy", "drive-reflection", "helper", "custom"] as const;
export type FormType = (typeof FORM_TYPES)[number];
export type FormStatus = "draft" | "published";

/**
 * Where a form came from. `built-in` lives in code (lib/forms/builtin.ts); `built-in-override` is an account's
 * copy-on-write edit of a built-in (`baseBuiltInId` + `baseBuiltInHash` say what it was copied from); `custom` was
 * made in the builder; `template` came from the template library (P23).
 */
export type FormOrigin = "built-in" | "built-in-override" | "custom" | "template";

/** The five phases every new form starts with, then any custom phase key (lowercase letters, digits, `-`/`_`, up to 24). */
export const STANDARD_PHASES = ["prematch", "auto", "teleop", "endgame", "misc"] as const;
export type StandardPhase = (typeof STANDARD_PHASES)[number];
export type PhaseKey = string;

export type FieldType =
  | "toggle"
  | "counter"
  | "checkbox"
  | "number"
  | "text"
  | "textarea"
  | "select"
  | "radio"
  | "rating"
  // P27: a range slider, photos, an ordered step builder and a checkbox grid
  | "slider"
  | "image"
  | "sequence"
  | "matrix"
  // CS rebuild: a list of recorded durations (cycle timers), and a read-only line of text that shows or hides with a condition
  | "timerList"
  | "notice"
  // T-290: a list of taps, each an estimate from `min` to `max` (a volley's balls, a push's balls); a new tap starts at `max`
  | "tallyList"
  // T-290: an overhead map of the field with numbered items (a game's flowers); stores one count per item (what this robot put there). Drawn from the
  // game config, turned to where the scout sits; not offered in the builder's palette
  | "fieldMap"
  // system fields: required where the form type needs them, locked, can be moved within Pre-Match but never deleted or retyped
  | "matchPicker"
  | "teamPicker"
  | "scoutName"
  // P27: the account's active events, and Red or Blue (which pulls that alliance's teams from the schedule)
  | "eventPicker"
  | "alliancePicker";

export const SYSTEM_FIELD_TYPES = ["matchPicker", "teamPicker", "scoutName", "eventPicker", "alliancePicker"] as const;
export type SystemFieldType = (typeof SYSTEM_FIELD_TYPES)[number];

export const USER_FIELD_TYPES = ["toggle", "counter", "checkbox", "number", "text", "textarea", "select", "radio", "rating", "slider", "image", "sequence", "matrix", "timerList", "notice", "tallyList", "fieldMap"] as const;
export type UserFieldType = (typeof USER_FIELD_TYPES)[number];
/** The types an author can add or switch a field to in the builder: every user type but the field map, which only a game config describes (T-290). */
export const PALETTE_FIELD_TYPES: readonly UserFieldType[] = USER_FIELD_TYPES.filter((t) => t !== "fieldMap");

/** The fixed storage key of each system field (it lives on the entry itself: `match`, `teamNumber`, ...). */
export const SYSTEM_FIELD_KEYS: Record<SystemFieldType, string> = {
  matchPicker: "match",
  teamPicker: "teamNumber",
  scoutName: "scoutName",
  eventPicker: "eventCode",
  alliancePicker: "alliance",
};

/**
 * A SYSTEM field is a picker of a system type with its fixed key. A `teamPicker` with any other key (the one inside a per-team repeating group, which
 * holds that slot's team and can be changed) is an ordinary field: it can be moved, duplicated and deleted.
 */
export const isSystemField = (f: { type: string; key: string }): boolean =>
  (SYSTEM_FIELD_TYPES as readonly string[]).includes(f.type) && SYSTEM_FIELD_KEYS[f.type as SystemFieldType] === f.key;

/**
 * The system fields a form of each type must carry (once each, outside any repeating group). A match-scout form has the match, the team and
 * the scout; the others need what their page asks for first. `custom` forms need none.
 */
export const REQUIRED_SYSTEM_FIELDS: Record<FormType, readonly SystemFieldType[]> = {
  "match-scout": ["matchPicker", "teamPicker", "scoutName"],
  "lead-scout": ["eventPicker", "matchPicker", "alliancePicker", "scoutName"],
  "pit-scout": ["eventPicker", "teamPicker", "scoutName"],
  "team-strategy": ["eventPicker", "teamPicker", "scoutName"],
  "match-strategy": ["eventPicker", "alliancePicker", "matchPicker", "scoutName"],
  "drive-reflection": ["eventPicker", "alliancePicker", "matchPicker", "scoutName"],
  helper: ["eventPicker", "scoutName"],
  custom: [],
};

/** One uploaded photo (the `image` field's value is a list of these). */
export type ImageValue = { url: string; pathname: string; size: number; contentType: string };

/** A sticky note (P27/P28): free-form text with a theme-safe colour. */
export type StickyNote = { id: string; text: string; color: string; createdAt: number; pinned?: boolean };

export type FieldValue = boolean | number | string;
/**
 * What one field stores. Most are plain (boolean, number, string); P27 adds a list of step ids (`sequence`), one boolean per cell keyed
 * `${rowKey}_${colKey}` (`matrix`) and a list of photos (`image`). A `timerList` stores its recorded durations in seconds (`number[]`).
 */
/**
 * Config of a counter's per-item "pointers" mode: how many items there are, what one is called, and the switch's label. `toggleKey` names a COUNTER field
 * of the same form that follows the item's owner: each item then also has a toggle, and the field counts the items OWNED BY THE SCOUTED ALLIANCE that have it on.
 * `ownedKey` names a counter field that holds how many items the scouted alliance owns (never below the toggle count). `detailKeys` are the key prefixes
 * (suffixed with the item number, 1-based) the per-item owner, count and toggle are stored under when an entry is submitted in pointers mode (T-043).
 */
export type AlliancePointers = {
  items: number;
  itemLabel: string;
  label: string;
  toggleKey?: string;
  ownedKey?: string;
  detailKeys?: { owner: string; count: string; toggle: string };
  /** T-303: how many elements fill one item's scoring volume; with it, each item's end-of-match count gets a fill gauge the scout fills to the height. */
  fillMax?: number;
  /** T-307: the section the end-of-match record is shown in (display only: the fields stay in their own section, so scoring and phases are unchanged). */
  endSection?: string;
};

/** A point on a field map (T-290): fractions 0 to 1 of the field as the audience sees it (x left to right, y from the rear wall to the audience wall). */
export type MapPoint = { x: number; y: number };
/** A rectangle drawn on a field map for orientation (an alliance area, a garden, the center structure), in the same fractions; may reach outside 0 to 1. */
export type MapLandmark = { x: number; y: number; w: number; h: number; tone: "red" | "blue" | "neutral"; label?: string };

export type FormValue = FieldValue | string[] | number[] | Record<string, boolean> | ImageValue[];
/** Values keyed by field `key`: what an entry stores, what the form edits, what scoring reads. */
export type FormValues = Record<string, FormValue>;

/**
 * A simple condition on another field: equals / greater than / checked. A field with `visibleWhen` is shown (and counted) only while it holds.
 * `xor` is the one two-field condition: it holds while exactly one of `fieldKey` and `otherFieldKey` is checked (REBUILT's shift parity: Won Auto
 * XOR Hub Activation Override). `value: false` inverts it (it then holds while both or neither is checked).
 */
export type VisibleWhen =
  | { fieldKey: string; op: "checked" }
  | { fieldKey: string; op: "equals"; value: string | number | boolean }
  | { fieldKey: string; op: "gt"; value: number }
  // holds while the field is anything but `value`, including when it has no value at all (an entry without a role shows every role's fields)
  | { fieldKey: string; op: "notEquals"; value: string | number | boolean }
  | { fieldKey: string; op: "xor"; otherFieldKey: string; value?: boolean };

export type ScoringMode = "none" | "whenOn" | "perTally" | "perUnit" | "byOption";
/**
 * Points for one field. `whenOn`: `value` when a toggle/checkbox is on. `perTally`: `value` per counter tally.
 * `perUnit`: `value` per unit of a number (or rating). `byOption`: the chosen option's own `points`. `cap` bounds the field's points.
 * A field's points roll into its section's phase subtotal.
 */
export type ScoringRule = { mode: ScoringMode; value?: number; cap?: number };

export type FieldOption = { value: string; label: string; points?: number };

export type AggregateKind = "sum" | "avg" | "rate" | "last" | "list";

/** How a field reaches Match Analytics, team stats and CSV. Defaults by type: counter = avg, toggle/checkbox = rate, text = list. */
export type FieldAnalytics = {
  include: boolean;
  /** Column label (default: the field's label). */
  label?: string;
  /** The middle header of the three-tier Match Analytics header (default: the group, else the section title). */
  category?: string;
  aggregate?: AggregateKind;
  /** Overrides the CSV header (default `Phase - Category - Label`). */
  csvHeader?: string;
  /** The game element this field scores on ("Hive"), so Team Profile can group points across phases (default: the group, else the label). */
  element?: string;
};

/**
 * Labels the built-in logic reads instead of hard-coded keys (P21). A form without a role simply doesn't get the behaviour.
 *  - primaryScoring: the form's headline scoring element(s).
 *  - reliability: a robot-failure incident (Team Breakdown's reliability pill is built from these).
 *  - neverStarted / died / disabled / recoveredFromFreeze: incidents the auto-flag rules reason about.
 *  - comments: the text field whose value is mirrored to the entry's summary comment (what Match Analytics and Team Profile show).
 * A field can carry several roles ("Died During Match" is both a reliability incident and `died`).
 */
export const STAT_ROLES = ["primaryScoring", "reliability", "neverStarted", "died", "disabled", "recoveredFromFreeze", "comments"] as const;
export type StatRole = (typeof STAT_ROLES)[number];

/** A step a `sequence` field offers (the pit scout's auto cycle): `maxCount` 1 = once, 0 = as often as wanted; `pin` forces it to the start or end. */
export type SequenceStep = { id: string; label: string; /** What the one-line summary says ("Hive" for the button "Score Into Hive"); the label when absent. */ shortLabel?: string; icon?: string; maxCount: 1 | 0; pin: "first" | "last" | null };

/** A row or column of a `matrix` field. */
export type MatrixAxis = { key: string; label: string };

export type FieldUi = {
  size?: "sm" | "md" | "lg";
  icon?: string;
  /** A theme-safe colour token (never a raw colour), so every theme stays legible. */
  color?: "default" | "primary" | "secondary" | "accent" | "success" | "warning" | "danger";
  width?: "full" | "half";
};

export type FormField = {
  /** Stable, never reused: what the builder tracks a field by, even if its key or label changes. */
  id: string;
  /** Unique data key: used in storage, CSV and analytics. Renaming needs a `keyAliases` entry on the form. */
  key: string;
  type: FieldType;
  label: string;
  helpText?: string;
  required?: boolean;
  default?: FieldValue;
  visibleWhen?: VisibleWhen;
  /** The sub-group (H2) this field sits in, within its section. */
  groupId?: string;
  ui?: FieldUi;
  placeholder?: string;
  /** counter */
  min?: number;
  max?: number;
  step?: number;
  /** number */
  decimals?: number;
  /** select / radio */
  options?: FieldOption[];
  /** rating: 1..scale */
  scale?: number;
  scoring?: ScoringRule;
  analytics?: FieldAnalytics;
  statRoles?: StatRole[];
  /** Auto-flag: a value above this is "unrealistic scoring" (counters/numbers). */
  unrealisticAbove?: number;
  /**
   * An alliance objective only one scout per alliance records (`lib/forms/alliance-role.ts`): the id of the role that records this field. Its value is stored
   * only for that role (absent, not 0, for the other), and team stats read it as an alliance stat over the entries that recorded it.
   */
  allianceRole?: string;
  /**
   * T-290: an alliance objective split between the alliance's robots: the key of the field holding what each robot put in (a tally list of volleys). A robot's
   * share is the alliance value × its own ÷ the alliance's (`lib/analytics/alliance-share.ts`); team stats show it beside the alliance stat.
   */
  shareBy?: string;
  /**
   * T-350: the phase the field's points count in, when it is not its section's (a game's end-of-match counts can sit in Endgame but score in Teleop,
   * as the manual and every stored entry have them). See `scorePhaseOf`.
   */
  scorePhase?: string;
  /**
   * A counter that can also be recorded per item, each item owned by an alliance (`lib/forms/alliance-pointers.ts`): only the items owned by the scouted
   * alliance add to this field's value. The scout chooses the mode (a device preference); the stored value is still this one counter.
   */
  alliancePointers?: AlliancePointers;
  /**
   * An answer that may be missing ("unknown"): an entry saved before the field existed, or imported with an empty cell, keeps it ABSENT (not off, not 0), so
   * readers can tell "not recorded" from "recorded as no". A NEW entry still starts from the field's default, so a scout who saw the form has answered.
   */
  optionalAnswer?: boolean;
  /** A short scouting tip shown while filling the form (P22). */
  tip?: string;
  /** slider: the labels at the two ends, and tick marks along the track (`min`, `max` and `step` are the integer range). */
  endLabels?: { min?: string; max?: string };
  ticks?: boolean;
  /**
   * slider as a labelled scale: one label per step, in order (`stepLabels[i]` names the step `min + i * step`). The stored value stays the step's
   * INDEX when `min` is 0 and `step` is 1 (CS's BPS / carry / preload scales store 0..N and show "1-3", "4-6"...). The control shows the current step's label.
   */
  stepLabels?: string[];
  /**
   * timerList: `max` is the longest single cycle in seconds (default 3600) and `maxCycles` how many cycles one list holds (default 100).
   * tallyList (T-290): each tap is a whole number from `min` (default 0) to `max` (default 4) and starts at `max`; `maxCycles` is how many taps one list holds (default 100).
   */
  maxCycles?: number;
  /** tallyList: what one tap is called ("Volley", "Push"); the button reads "+ Volley". fieldMap: what one item is called ("Flower"). */
  itemLabel?: string;
  /** tallyList: a counter or number field of the same form whose value, when above 0, replaces the taps' total (the scout counted exactly; the typed count wins over the estimate). */
  overrideKey?: string;
  /** fieldMap: where each numbered item sits and what else is drawn, as fractions of the field seen from the audience (x left to right, y rear to audience). */
  mapItems?: MapPoint[];
  mapLandmarks?: MapLandmark[];
  /** image: how many photos (default 1) and whether a phone opens its camera. */
  maxCount?: number;
  capture?: boolean;
  /** sequence: the catalog of steps. */
  steps?: SequenceStep[];
  /** matrix: the checkbox grid, and the cells ("row_col") that are not offered (e.g. "Leave" only in Auto). */
  rows?: MatrixAxis[];
  cols?: MatrixAxis[];
  disabledCells?: string[];
};

/**
 * A group whose fields are drawn once per team of the chosen alliance (P27): 2 in qualifications, up to 3 on a playoff alliance (the real
 * size comes from the schedule). Values are stored by slot, `t1_<fieldKey>`, `t2_<fieldKey>`, ... (`slotKey` in lib/forms/repeat.ts).
 */
export type GroupRepeat = { source: "allianceTeams"; maxSlots: number };

export type FormGroup = { id: string; title: string; repeat?: GroupRepeat };

/** The sticky notes side panel (P28): on or off for a form, and whether it starts open. Entries store `stickyNotes: StickyNote[]`. */
export type StickyNotesConfig = { enabled: boolean; defaultOpen: boolean };

/** What an entry's match is compared on to find its plan (`compareWith`). */
export type CompareMatchOn = "eventCode" | "matchKey" | "alliance";

/**
 * Plan versus actual (P27): on a form (Drive Reflection) that reflects on another's entries (Match Strategy). When the event, match and alliance are
 * chosen, the latest entry of `formId` for the same event/match/alliance is found; `fieldMap` (this form's field key -> the plan form's
 * field key; slot keys `t1_role` are mapped per slot automatically) says what to prefill and what to compare.
 */
export type CompareWith = { formId: string; matchOn: CompareMatchOn[]; fieldMap: Record<string, string> };

export type FormSection = {
  id: string;
  title: string;
  phase: PhaseKey;
  groups?: FormGroup[];
  fields: FormField[];
  visible: boolean;
  /** A theme-safe accent colour token (P22). */
  accent?: FieldUi["color"];
};

/**
 * Form-level scoring that is not a sum of per-field rules. `custom`: the score comes from the scorer registered under `scorer` (lib/forms/custom-scorers.ts;
 * `game:REBUILT` is the REBUILT game plugin's `scoreValues`), and the fields' own `scoring` rules are ignored.
 */
export type FormScoring = { mode: "custom"; scorer: string };

export type Form = {
  id: string;
  name: string;
  description: string;
  formType: FormType;
  /** Season / game tags, free-form ("rebuilt", "2026"). */
  tags: string[];
  version: number;
  status: FormStatus;
  scoringEnabled: boolean;
  /** CS rebuild: custom scoring. Absent = the sum of the fields' own rules (every form before REBUILT). */
  scoring?: FormScoring;
  sections: FormSection[];
  /** P27: the sticky notes panel setting. */
  stickyNotes?: StickyNotesConfig;
  /** P27: plan versus actual (see CompareWith). */
  compareWith?: CompareWith;
  origin: FormOrigin;
  baseBuiltInId?: string;
  /** The built-in's content hash when this override was made, to notice later changes to the code-defined original. */
  baseBuiltInHash?: string;
  templateId?: string;
  templateVersion?: number;
  /** Old key -> current key, so entries stored under a renamed key still read correctly. */
  keyAliases?: Record<string, string>;
  /** Custom phase labels (key -> label) for phases outside the five standard ones. */
  phaseLabels?: Record<string, string>;
  createdBy: string;
  createdAt?: number;
  updatedAt?: number;
};

export const PHASE_LABELS: Record<StandardPhase, string> = {
  prematch: "Pre-Match",
  auto: "Autonomous",
  teleop: "Teleoperated",
  endgame: "Endgame",
  misc: "Misc",
};

export function phaseLabel(form: Pick<Form, "phaseLabels">, phase: PhaseKey): string {
  return form.phaseLabels?.[phase] ?? PHASE_LABELS[phase as StandardPhase] ?? phase;
}

/** The phase a field's points count in: its own `scorePhase` (T-350), else its section's. */
export const scorePhaseOf = (field: Pick<FormField, "scorePhase">, section: Pick<FormSection, "phase">): string => field.scorePhase ?? section.phase;
