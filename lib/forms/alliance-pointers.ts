import { storageKey } from "@/config/brand";
import type { AlliancePointers, FormField, FormValue, FormValues } from "@/lib/forms/types";

export type { AlliancePointers } from "@/lib/forms/types";

// "Pointers" mode of an alliance-owned tally (T-043). A counter field can offer a second way to be recorded: one counter per item (a game element), and
// under each counter the alliance that OWNS the item. Only the items owned by the alliance the scout is scouting count; an item owned by the opposing alliance
// scores nothing for the scouted robot. The counted sum is written to the counter field's own key, so scoring, analytics, the radar and every stored entry keep
// reading the one field they always read. The per-item detail lives in private `__ptr.` keys of the form values, which keep the draft complete; when an entry is
// submitted they are replaced by real keys (`withPointerDetail`: each item's owner, count and toggle, only when the config names `detailKeys`) so the owners are kept.
// A config may also name an owned-item counter (`ownedKey`) and a counter of owned items with the per-item toggle on (`toggleKey`, T-043).

export type PointerAlliance = "red" | "blue";

export const POINTER_KEY_PREFIX = "__ptr.";

export const pointerCountKey = (fieldKey: string, item: number): string => `${POINTER_KEY_PREFIX}${fieldKey}.count${item}`;
export const pointerOwnerKey = (fieldKey: string, item: number): string => `${POINTER_KEY_PREFIX}${fieldKey}.owner${item}`;

const count = (v: FormValue | undefined): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

export const pointerToggleKey = (fieldKey: string, item: number): string => `${POINTER_KEY_PREFIX}${fieldKey}.toggle${item}`;

export const ownerOf =(v: FormValue | undefined): PointerAlliance | null => (v === "red" || v === "blue" ? v : null);

/** One item's counter and owner, read from the form values (1-based item numbers). */
export function pointerItems(values: FormValues, fieldKey: string, items: number): { item: number; count: number; owner: PointerAlliance | null; toggle: boolean }[] {
  return Array.from({ length: items }, (_, i) => ({
    item: i + 1,
    count: count(values[pointerCountKey(fieldKey, i + 1)]),
    owner: ownerOf(values[pointerOwnerKey(fieldKey, i + 1)]),
    toggle: values[pointerToggleKey(fieldKey, i + 1)] === true,
  }));
}

/** How many items the scouted alliance owns that have the per-item toggle on. An unowned item, or one owned by the other alliance, does not count. */
export function pointerToggleCount(values: FormValues, fieldKey: string, items: number, scouted: PointerAlliance | null): number {
  return scouted === null ? 0 : pointerItems(values, fieldKey, items).filter((p) => p.owner === scouted && p.toggle).length;
}

/** How many items the scouted alliance owns (the owned-flower counter in pointers mode). */
export function pointerOwnedCount(values: FormValues, fieldKey: string, items: number, scouted: PointerAlliance | null): number {
  return scouted === null ? 0 : pointerItems(values, fieldKey, items).filter((p) => p.owner === scouted).length;
}

/** The tally the scouted alliance earns: the sum of the counters of the items it owns. An item with no owner chosen, or owned by the other alliance, adds nothing. */
export function pointerTotal(values: FormValues, fieldKey: string, items: number, scouted: PointerAlliance | null): number {
  if (scouted === null) return 0;
  return pointerItems(values, fieldKey, items).reduce((sum, p) => (p.owner === scouted ? sum + p.count : sum), 0);
}

/** The alliance a team plays on in a match (its red or blue team list), or null when it is on neither. */
export function allianceOfTeam(match: { redTeams: readonly number[]; blueTeams: readonly number[] }, teamNumber: number | null): PointerAlliance | null {
  if (teamNumber === null) return null;
  return match.redTeams.includes(teamNumber) ? "red" : match.blueTeams.includes(teamNumber) ? "blue" : null;
}

/** The field a form offers pointers mode on (the first one with a valid config), or null. */
export function pointerField(form: { sections: readonly { fields: readonly FormField[] }[] }): FormField | null {
  for (const s of form.sections) for (const f of s.fields) if (f.alliancePointers && f.alliancePointers.items >= 1) return f;
  return null;
}

/** The values with `key` set to `value`, or the SAME object when it already holds it (and when the entry does not hold the key at all: it stays absent). */
function setPresent(values: FormValues, key: string, value: FormValue): FormValues {
  if (values[key] === undefined || values[key] === value) return values;
  return { ...values, [key]: value };
}

/**
 * Keeps the two tallies of a pointers config consistent (T-043): the toggle count (Bottom Nectar) cannot exceed the number of items, and the owned count is
 * never below the toggle count (a scout who types Bottom Nectar first is not reset to 0) nor above the number of items. Only keys the entry holds are touched.
 */
export function withOwnedFloor(values: FormValues, config: AlliancePointers): FormValues {
  const { toggleKey, ownedKey } = config;
  if (!toggleKey || !ownedKey) return values;
  let next = values;
  let toggled = 0;
  if (next[toggleKey] !== undefined) {
    toggled = Math.min(config.items, count(next[toggleKey]));
    next = setPresent(next, toggleKey, toggled);
  }
  if (next[ownedKey] !== undefined) next = setPresent(next, ownedKey, Math.min(config.items, Math.max(count(next[ownedKey]), toggled)));
  return next;
}

/**
 * The values with the counted figures written (pointers mode on and the alliance known): the total to the field's own key, the number of owned items
 * to `ownedKey`, the number of owned items with the toggle on to `toggleKey`; then the owned floor. Or the SAME object when nothing changes, so a state
 * update from it can bail out. Pure.
 */
export function withPointerTotal(values: FormValues, field: Pick<FormField, "key" | "alliancePointers">, scouted: PointerAlliance | null, on: boolean): FormValues {
  const config = field.alliancePointers;
  if (!config) return values;
  let next = values;
  // a field the entry does not hold (the other alliance role's) stays absent
  if (on && scouted !== null && values[field.key] !== undefined) {
    next = setPresent(next, field.key, pointerTotal(values, field.key, config.items, scouted));
    if (config.toggleKey) next = setPresent(next, config.toggleKey, pointerToggleCount(values, field.key, config.items, scouted));
    if (config.ownedKey) next = setPresent(next, config.ownedKey, pointerOwnedCount(values, field.key, config.items, scouted));
  }
  return withOwnedFloor(next, config);
}

/** The values without the private per-item keys. Returns the same object when there are none. */
export function withoutPointerDetail(values: FormValues): FormValues {
  const keys = Object.keys(values).filter((k) => k.startsWith(POINTER_KEY_PREFIX));
  if (keys.length === 0) return values;
  const next = { ...values };
  for (const k of keys) delete next[k];
  return next;
}

/**
 * What an entry is submitted with (T-043): the private per-item keys are removed and, when pointers mode was on (alliance known) and the entry holds the
 * field, each item's owner (absent when not chosen), count and toggle are stored under real keys (`detailKeys` prefix + item number). With pointers mode off
 * nothing is stored for the items. The counted totals themselves were already written by `withPointerTotal`.
 */
export function withPointerDetail(values: FormValues, field: Pick<FormField, "key" | "alliancePointers"> | null, scouted: PointerAlliance | null, on: boolean): FormValues {
  const config = field?.alliancePointers;
  const clean = withoutPointerDetail(values);
  if (!field || !config?.detailKeys || !on || scouted === null || values[field.key] === undefined) return clean;
  const { owner, count: countPrefix, toggle } = config.detailKeys;
  const next: FormValues = { ...clean };
  for (const p of pointerItems(values, field.key, config.items)) {
    if (p.owner !== null) next[`${owner}${p.item}`] = p.owner;
    next[`${countPrefix}${p.item}`] = p.count;
    next[`${toggle}${p.item}`] = p.toggle;
  }
  return next;
}

// --- the scout's choice to use pointers mode, kept on the device (a preference, not part of any entry) ---

const PREF_KEY = storageKey("flower-pointers");

type PrefStorage = Pick<Storage, "getItem" | "setItem">;

/** Is pointers mode switched on for this device? Off when nothing is stored or storage is unavailable. */
export function readPointersPreference(storage: PrefStorage | null): boolean {
  try {
    return storage?.getItem(PREF_KEY) === "1";
  } catch {
    return false;
  }
}

export function writePointersPreference(storage: PrefStorage | null, on: boolean): void {
  try {
    storage?.setItem(PREF_KEY, on ? "1" : "0");
  } catch {
    // storage full or blocked: the switch still works for this visit
  }
}
