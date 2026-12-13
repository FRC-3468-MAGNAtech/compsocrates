import type { ScoutEntry } from "@/lib/scout-entries";
import type { MatchType } from "@/lib/events/types";
import { playoffLabel } from "@/lib/events/finals-registry";
import { DEFAULT_FORM_ID, GAME_FORMS } from "@/lib/forms/builtin";
import { entryValues } from "@/lib/forms/entry-values";
import { coerceTallyList, coerceTimerList, matrixCells, resolveAlias, tallyStats, tallyTotal, timerStats } from "@/lib/forms/values";
import { repeatGroupOf, slotKey } from "@/lib/forms/repeat";
import { countSteps, parseSequenceSummary, summarizeSequence } from "@/lib/forms/sequence";
import { joinNotes } from "@/lib/forms/values";
import { isSystemField, phaseLabel, scorePhaseOf, type Form, type FormField, type FormSection, type FormValues, type ImageValue } from "@/lib/forms/types";

export type ColumnType =
  | "match"
  | "team"
  | "scoutName"
  | "boolean"
  | "count"
  | "score"
  | "comments"
  | "accuracy"
  | "scriptStatus"
  | "actions"
  | "text"
  // An identifier (a Session ID): fixed width, middle-truncated with the full value in a tooltip, and a copy control.
  | "id"
  | "badge"
  // P27: a sticky-notes cell (joined with " | ", collapsed to one line like Comments) and a photo gallery cell (thumbnails and a count)
  | "notes"
  | "photos"
  // T-267: an event code, shown as the event's name (the code is what sorts and exports)
  | "event";

export type AnalyticsColumn = {
  key: string;
  phase: string;
  category: string;
  label: string;
  type: ColumnType;
  sortable: boolean;
  sticky?: boolean;
  /** px width — used for both rendering and sticky left-offset math. */
  width: number;
  getValue: (entry: ScoutEntry) => unknown;
  /** Only needed when the natural sort order isn't just getValue() itself (e.g. match type+number). */
  getSortValue?: (entry: ScoutEntry) => number | string;
  /** `type: "badge"` only — a Badge-compatible className for this row's value. */
  getBadgeClassName?: (entry: ScoutEntry) => string;
  /** P21: the schema's own CSV header for this column (default `Phase - Category - Label`). */
  csvHeader?: string;
  /** P21: the form field a column was derived from (absent for the match/team/scout, score, accuracy and action columns): what CSV import coerces cells with. */
  field?: FormField;
  /** P27: the storage key this column reads and CSV import writes, when it isn't the field's own key (a per-team slot `t1_notes`). */
  valueKey?: string;
  /** P27: how CSV import turns this column's cell into stored values, for the columns that aren't one plain value (a matrix cell, a sequence's summary, photo links). */
  parseCell?: (cell: string, values: FormValues) => void;
  /** P27: a column computed from other columns (a photo count, the count of each sequence step, notes, plan differences): exported, never imported. */
  derived?: boolean;
};

export type GameSchema = {
  id: string;
  name: string;
  columns: AnalyticsColumn[];
};

export const MATCH_TYPE_PREFIX: Record<MatchType, string> = {
  Practice: "P",
  Qualification: "Q",
  Playoff: "F",
};

const MATCH_TYPE_ORDER: Record<MatchType, number> = {
  Practice: 0,
  Qualification: 1,
  Playoff: 2,
};

/** "Q12", "P3"; a playoff match is "SF5" (the bracket) or "F14" (the final series) once its event's playoffs are loaded, else "F5" (T-366). */
export function formatMatch(entry: Pick<ScoutEntry, "matchType" | "matchNumber"> & { eventCode?: string | null }): string {
  return playoffLabel(entry) ?? `${MATCH_TYPE_PREFIX[entry.matchType]}${entry.matchNumber}`;
}

export function matchSortValue(entry: Pick<ScoutEntry, "matchType" | "matchNumber">): number {
  return MATCH_TYPE_ORDER[entry.matchType] * 100_000 + entry.matchNumber;
}

/** The three-tier header text and CSV header for a column: `Phase - Category - Label`, unless the schema overrides it. */
export function csvHeaderFor(col: Pick<AnalyticsColumn, "phase" | "category" | "label" | "csvHeader">): string {
  return col.csvHeader ?? `${col.phase} - ${col.category} - ${col.label}`;
}

// --- deriving columns from a form (P21) ---------------------------------------------------------------------

const STANDARD_SCORE_LABEL: Record<string, string> = { auto: "Auto", teleop: "Teleop", endgame: "Endgame" };
const STANDARD_SCORE_KEY: Record<string, string> = { auto: "scoreAuto", teleop: "scoreTeleop", endgame: "scoreEndgame" };

function fieldColumnType(f: FormField): ColumnType | null {
  switch (f.type) {
    case "toggle":
    case "checkbox":
      return "boolean";
    case "counter":
    case "number":
    case "rating":
    case "slider":
      return "count";
    case "select":
    case "radio":
    case "text":
    case "teamPicker":
    case "sequence":
    case "timerList":
    case "tallyList":
    case "fieldMap":
      return "text";
    case "image":
      return "photos";
    case "textarea":
      return "comments";
    default:
      return null;
  }
}

const WIDTH: Record<string, number> = { boolean: 120, count: 110, text: 140, comments: 260, notes: 260, photos: 180 };

function fieldColumn(form: Form, section: FormSection, field: FormField, type: ColumnType, valuesOf: (e: ScoutEntry) => Record<string, unknown>, slot: number | null = null): AnalyticsColumn {
  const group = section.groups?.find((g) => g.id === field.groupId)?.title;
  // P27: a field in a per-team group is one column per slot, read and written under its slot key (t1_notes)
  const key = slot === null ? field.key : slotKey(slot, field.key);
  const getValue = (e: ScoutEntry): unknown => {
    const v = valuesOf(e)[key];
    if (v === undefined) return null;
    if (type === "boolean") return v === true;
    // P30: a number field nobody filled in stays blank (not 0), so it exports blank and imports back blank
    if (type === "count" && field.type === "number" && v === "") return null;
    if (type === "count") return typeof v === "number" ? v : Number(v) || 0;
    if (field.type === "select" || field.type === "radio") return field.options?.find((o) => o.value === v)?.label ?? String(v);
    if (field.type === "sequence") return Array.isArray(v) ? summarizeSequence(field.steps ?? [], v as string[]) : "";
    // cycle timers: the recorded seconds joined with " | " ("12.5 | 8.25"), which CSV import reads back
    if (field.type === "timerList" || field.type === "tallyList" || field.type === "fieldMap") return Array.isArray(v) ? (v as unknown[]).join(" | ") : "";
    if (field.type === "image") return Array.isArray(v) ? (v as ImageValue[]).map((p) => p.url).join(" | ") : "";
    return typeof v === "string" ? v : String(v);
  };
  const label = field.analytics?.label ?? field.label;
  const parseCell: AnalyticsColumn["parseCell"] | undefined =
    field.type === "sequence"
      ? (cell, values) => {
          values[key] = parseSequenceSummary(field.steps ?? [], cell);
        }
      : field.type === "timerList"
        ? (cell, values) => {
            values[key] = coerceTimerList(field, cell.split("|").map((s) => s.trim()));
          }
        : field.type === "tallyList"
        ? (cell, values) => {
            values[key] = coerceTallyList(field, cell.split("|").map((s) => s.trim()));
          }
        : field.type === "image"
        ? (cell, values) => {
            values[key] = cell
              .split("|")
              .map((u) => u.trim())
              .filter((u) => /^https:\/\//.test(u))
              .map((url) => ({ url, pathname: "", size: 0, contentType: "" }));
          }
        : undefined;
  return {
    key,
    phase: section.title,
    category: field.analytics?.category ?? group ?? section.title,
    label: slot === null ? label : `${label} (team ${slot})`,
    type,
    sortable: type !== "comments" && type !== "photos",
    width: WIDTH[type] ?? 120,
    getValue,
    ...(field.analytics?.csvHeader ? { csvHeader: slot === null ? field.analytics.csvHeader : `${field.analytics.csvHeader} (team ${slot})` } : {}),
    field,
    ...(slot !== null ? { valueKey: key } : {}),
    ...(parseCell ? { parseCell } : {}),
  };
}

/**
 * Every column one field produces. Most fields are one column; a repeating group's field is one per slot; and P27's richer fields add more: a matrix is one
 * yes/no column per cell, a sequence adds a count per step, photos add a photo count. Extra columns that are computed (counts) are `derived`: exported, never imported.
 */
function columnsForField(form: Form, section: FormSection, field: FormField, valuesOf: (e: ScoutEntry) => Record<string, unknown>): AnalyticsColumn[] {
  const group = section.groups?.find((g) => g.id === field.groupId)?.title;
  const category = field.analytics?.category ?? group ?? section.title;
  const label = field.analytics?.label ?? field.label;
  const rep = repeatGroupOf(section, field);

  if (field.type === "matrix") {
    // One boolean per cell, keyed `${rowKey}_${colKey}` inside the field's value (a repeating group isn't allowed to hold a matrix: checkForm doesn't forbid it, but slots then read their own record)
    const slots = rep ? Array.from({ length: rep.repeat.maxSlots }, (_, i) => i + 1) : [null];
    return slots.flatMap((slot) => {
      const vk = slot === null ? field.key : slotKey(slot, field.key);
      return matrixCells(field).map((cell): AnalyticsColumn => {
        const row = field.rows?.find((r) => cell.startsWith(`${r.key}_`) && field.cols?.some((c) => cell === `${r.key}_${c.key}`));
        const col = field.cols?.find((c) => cell === `${row?.key}_${c.key}`);
        return {
          key: `${vk}__${cell}`,
          phase: section.title,
          category,
          label: `${label}: ${row?.label ?? cell} / ${col?.label ?? ""}${slot === null ? "" : ` (team ${slot})`}`,
          type: "boolean",
          sortable: true,
          width: 120,
          getValue: (e) => {
            const v = valuesOf(e)[vk];
            return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, boolean>)[cell] === true : v === undefined ? null : false;
          },
          field,
          valueKey: vk,
          parseCell: (text, values) => {
            const rec = values[vk] && typeof values[vk] === "object" && !Array.isArray(values[vk]) ? { ...(values[vk] as Record<string, boolean>) } : {};
            rec[cell] = text.trim() === "Y";
            values[vk] = rec;
          },
        };
      });
    });
  }

  const type = fieldColumnType(field);
  if (!type) return [];
  const slots = rep ? Array.from({ length: rep.repeat.maxSlots }, (_, i) => i + 1) : [null];
  const out: AnalyticsColumn[] = [];
  for (const slot of slots) {
    out.push(fieldColumn(form, section, field, type, valuesOf, slot));
    const vk = slot === null ? field.key : slotKey(slot, field.key);
    const suffix = slot === null ? "" : ` (team ${slot})`;
    if (field.type === "image") {
      out.push({ key: `${vk}__count`, phase: section.title, category, label: `${label} (photos)${suffix}`, type: "count", sortable: true, width: 110, derived: true, getValue: (e) => (Array.isArray(valuesOf(e)[vk]) ? (valuesOf(e)[vk] as unknown[]).length : null) });
    }
    if (field.type === "timerList") {
      const list = (e: ScoutEntry): number[] | null => {
        const v = valuesOf(e)[vk];
        return Array.isArray(v) ? coerceTimerList(field, v) : null;
      };
      const derived = (suffix2: string, text: string, pick: (s: ReturnType<typeof timerStats>) => number) =>
        out.push({ key: `${vk}__${suffix2}`, phase: section.title, category, label: `${label} (${text})${suffix}`, type: "count", sortable: true, width: 110, derived: true, getValue: (e) => { const l = list(e); return l === null ? null : pick(timerStats(l)); } });
      derived("count", "cycles", (s) => s.count);
      derived("total", "total s", (s) => s.total);
      derived("avg", "avg s", (s) => s.avg);
    }
    if (field.type === "tallyList") {
      // T-290: the tap count ("volleys") and their sum ("balls"), each its own sortable number column
      const list = (e: ScoutEntry): number[] | null => {
        const v = valuesOf(e)[vk];
        return Array.isArray(v) ? coerceTallyList(field, v) : null;
      };
      const items = (field.itemLabel?.trim() || "tap").toLowerCase();
      const derived = (suffix2: string, text: string, pick: (s: ReturnType<typeof tallyStats>) => number) =>
        out.push({ key: `${vk}__${suffix2}`, phase: section.title, category, label: `${label} (${text})${suffix}`, type: "count", sortable: true, width: 110, derived: true, getValue: (e) => { const l = list(e); return l === null ? null : pick(tallyStats(l)); } });
      derived("count", `${items}s`, (s) => s.count);
      // the total follows the tally list's override when the scout typed one (above 0), as every other reader does
      out.push({ key: `${vk}__total`, phase: section.title, category, label: `${label} (total)${suffix}`, type: "count", sortable: true, width: 110, derived: true, getValue: (e) => (list(e) === null ? null : tallyTotal(valuesOf(e), { ...field, key: vk })) });
    }
    if (field.type === "sequence") {
      for (const step of field.steps ?? []) {
        out.push({
          key: `${vk}__step_${step.id}`,
          phase: section.title,
          category,
          label: `${label}: ${step.label} (count)${suffix}`,
          type: "count",
          sortable: true,
          width: 110,
          derived: true,
          getValue: (e) => {
            const v = valuesOf(e)[vk];
            return Array.isArray(v) ? (countSteps(field.steps ?? [], v as string[])[step.id] ?? 0) : null;
          },
        });
      }
    }
  }
  return out;
}

/**
 * The Match Analytics table for a form, derived entirely from the schema: the sticky Match / Team / Scout columns, one column per
 * field with analytics `include` (three-tier header: section title > category > label), the per-phase score columns and Total (when
 * scoring is on), the comments, the accuracy columns (when scoring is on) and the row actions.
 */
export function buildGameSchema(form: Form): GameSchema {
  const valuesOf = (e: ScoutEntry) => entryValues(e, { keyAliases: form.keyAliases });
  const columns: AnalyticsColumn[] = [];

  columns.push(
    {
      key: "match",
      phase: "Information",
      category: "Information",
      label: "Match",
      type: "match",
      sortable: true,
      sticky: true,
      width: 90,
      getValue: formatMatch,
      getSortValue: matchSortValue,
    },
    {
      key: "team",
      phase: "Information",
      category: "Information",
      label: "Team",
      type: "team",
      sortable: true,
      sticky: true,
      width: 124, // T-271: a five-digit number and the "Us" tag side by side, each on one line
      getValue: (e) => e.teamNumber,
    },
    {
      key: "scout",
      phase: phaseLabel(form, "prematch"),
      category: "Pre-Match",
      label: "Scout",
      type: "scoutName",
      sortable: true,
      sticky: true,
      width: 150,
      getValue: (e) => e.scoutName,
    }
  );

  const commentColumns: AnalyticsColumn[] = [];
  for (const section of form.sections) {
    for (const field of section.fields) {
      if (isSystemField(field)) continue;
      if (field.analytics && field.analytics.include === false) continue;
      for (const column of columnsForField(form, section, field, valuesOf)) (column.type === "comments" ? commentColumns : columns).push(column);
    }
  }

  if (form.scoringEnabled) {
    const scoringPhases: string[] = [];
    // custom scoring (a game plugin) scores the three standard phases; field scoring scores the phases whose fields have a rule
    if (form.scoring?.mode === "custom") scoringPhases.push("auto", "teleop", "endgame");
    else {
      for (const s of form.sections) {
        for (const f of s.fields) if (f.scoring && f.scoring.mode !== "none" && !scoringPhases.includes(scorePhaseOf(f, s))) scoringPhases.push(scorePhaseOf(f, s));
      }
    }
    for (const phase of scoringPhases) {
      const standard = phase in STANDARD_SCORE_KEY;
      columns.push({
        key: standard ? STANDARD_SCORE_KEY[phase] : `score_${phase}`,
        phase: "General",
        category: "Score",
        label: STANDARD_SCORE_LABEL[phase] ?? phaseLabel(form, phase),
        type: "count",
        sortable: true,
        width: 110,
        // null (shown as an em dash) for an entry whose form had scoring off, in a table that mixes forms
        getValue: (e) => (e.scored === false ? null : standard ? (e.score as unknown as Record<string, number>)[phase] : (e.score.byPhase?.[phase] ?? 0)),
      });
    }
    columns.push({ key: "scoreTotal", phase: "General", category: "Score", label: "Total", type: "score", sortable: true, width: 110, getValue: (e) => (e.scored === false ? null : e.score.total) });
  }

  columns.push(...commentColumns);

  // P27: the sticky notes (joined with " | ") and, for a plan-versus-actual form, how many answers differed from the plan
  if (form.stickyNotes?.enabled) {
    columns.push({ key: "stickyNotes", phase: "Misc", category: "Notes", label: "Notes", type: "notes", sortable: false, width: 260, derived: true, getValue: (e) => joinNotes(e.stickyNotes) });
  }
  if (form.compareWith) {
    columns.push({ key: "planDifferences", phase: "General", category: "Plan", label: "Differences from plan", type: "count", sortable: true, width: 150, derived: true, getValue: (e) => e.planDifferences ?? null });
  }

  if (form.scoringEnabled) {
    columns.push(
      { key: "accuracy", phase: "General", category: "Accuracy Script", label: "Alliance Accuracy", type: "accuracy", sortable: true, width: 150, getValue: (e) => e.accuracy?.value ?? null },
      { key: "scriptStatus", phase: "General", category: "Script Status", label: "Script Status", type: "scriptStatus", sortable: true, width: 140, getValue: (e) => e.accuracy?.status ?? "not-applicable" }
    );
  }
  columns.push({ key: "actions", phase: "Actions", category: "Actions", label: "Actions", type: "actions", sortable: false, width: 160, getValue: () => null });

  return { id: form.id, name: form.name, columns };
}

/**
 * One form that has every field any of `forms` has, so a single table (and its CSV) can show entries from different forms or different
 * versions of one form together. Sections merge by id and fields by key (the first form's wins); a field whose key was renamed (it's an
 * alias source in any form) is dropped in favour of its current key, since `entryValues` re-keys old values to the current one.
 * Scoring is on if any form scores. With one form this is that form.
 */
export function unionForms(forms: readonly Form[]): Form {
  if (forms.length === 1) return forms[0];
  const [first, ...rest] = forms;
  const aliases: Record<string, string> = {};
  for (const f of forms) Object.assign(aliases, f.keyAliases ?? {});

  const sections: FormSection[] = first.sections.map((s) => ({ ...s, groups: s.groups ? [...s.groups] : undefined, fields: [...s.fields] }));
  const byId = new Map(sections.map((s) => [s.id, s]));
  const keys = new Set(sections.flatMap((s) => s.fields.map((f) => f.key)));
  for (const form of rest) {
    for (const s of form.sections) {
      let target = byId.get(s.id);
      if (!target) {
        target = { ...s, groups: s.groups ? [...s.groups] : undefined, fields: [] };
        sections.push(target);
        byId.set(s.id, target);
      }
      for (const field of s.fields) {
        if (keys.has(field.key)) continue;
        keys.add(field.key);
        target.fields.push(field);
        const group = s.groups?.find((g) => g.id === field.groupId);
        if (group && !target.groups?.some((g) => g.id === group.id)) target.groups = [...(target.groups ?? []), group];
      }
    }
  }
  // drop renamed fields whose current key exists
  for (const s of sections) s.fields = s.fields.filter((f) => !(f.key in aliases && keys.has(resolveAlias(f.key, aliases)) && resolveAlias(f.key, aliases) !== f.key));

  return { ...first, sections, scoringEnabled: forms.some((f) => f.scoringEnabled), keyAliases: Object.keys(aliases).length > 0 ? aliases : undefined };
}

/** The three games' analytics tables, by form id (the game filter's ids). Account forms (custom or edited) are derived on demand with `buildGameSchema`. */
export const GAMES: Record<string, GameSchema> = Object.fromEntries(Object.entries(GAME_FORMS).map(([id, form]) => [id, buildGameSchema(form)]));

export const DEFAULT_GAME_ID = DEFAULT_FORM_ID;

/**
 * Match Analytics with All events: a match number repeats at every event, so an Event column follows the Match column (the real-event schema is never
 * mutated; this is a copy, like `withPracticeColumns`).
 */
export function withEventColumn(schema: GameSchema): GameSchema {
  const eventColumn: AnalyticsColumn = {
    key: "event",
    phase: "Information",
    category: "Information",
    label: "Event",
    type: "event",
    sortable: true,
    width: 200,
    getValue: (e) => e.eventCode,
  };
  const insertAt = schema.columns.findIndex((c) => c.key === "match") + 1;
  const columns = [...schema.columns];
  columns.splice(insertAt, 0, eventColumn);
  return { ...schema, columns };
}

/**
 * P9: Match Analytics' "Practice Scouted Matches" toggle inserts a Session
 * ID column and a source/mode badge right after the sticky Scout column —
 * the real-event schema is never mutated, so the normal (unchecked) view's
 * columns are untouched. `getValue`/`getBadgeClassName` read `source`/`mode`
 * straight off the entry — practice-mode's display entries carry a
 * session-derived `accuracy` by then, so the
 * existing "accuracy"/"scriptStatus" columns need no changes at all.
 */
export function withPracticeColumns(schema: GameSchema): GameSchema {
  const sessionIdColumn: AnalyticsColumn = {
    key: "sessionId",
    phase: "Information",
    category: "Information",
    label: "Session ID",
    type: "id",
    sortable: true,
    width: 160,
    getValue: (e) => e.sessionId ?? "—",
  };
  const sourceColumn: AnalyticsColumn = {
    key: "practiceSource",
    phase: "Information",
    category: "Information",
    label: "Source",
    type: "badge",
    sortable: true,
    width: 150,
    getValue: (e) =>
      e.source === "live" ? "Live" : e.mode === "competitive" ? "Practice · Competitive" : e.mode === "trial" ? "Practice · Trial" : "Practice",
    getBadgeClassName: (e) =>
      e.source === "live"
        ? "bg-violet-500/15 text-violet-300 border border-violet-400/30"
        : "bg-sky-500/15 text-sky-300 border border-sky-400/30",
  };
  const insertAt = schema.columns.findIndex((c) => c.key === "scout") + 1;
  const columns = [...schema.columns];
  columns.splice(insertAt, 0, sessionIdColumn, sourceColumn);
  return { ...schema, columns };
}
