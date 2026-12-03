import { storageKey } from "@/config/brand";
import type { FormField, FormValue, FormValues } from "@/lib/forms/types";

export type { AlliancePointers } from "@/lib/forms/types";

// "Pointers" mode of an alliance-owned tally (T-043). A counter field can offer a second way to be recorded: one counter per item (a game element), and
// under each counter the alliance that OWNS the item. Only the items owned by the alliance the scout is scouting count; an item owned by the opposing alliance
// scores nothing for the scouted robot. The counted sum is written to the counter field's own key, so scoring, analytics, the radar and every stored entry keep
// reading the one field they always read: nothing new is stored. The per-item detail lives in private `__ptr.` keys of the form values, which keep the draft
// complete and are removed before an entry is submitted (`withoutPointerDetail`).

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

/** Is the following toggle on for the scouted alliance: some item it owns has the toggle on. An unowned item, or one owned by the other alliance, does not count. */
export function pointerToggleOn(values: FormValues, fieldKey: string, items: number, scouted: PointerAlliance | null): boolean {
  return scouted !== null && pointerItems(values, fieldKey, items).some((p) => p.owner === scouted && p.toggle);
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

/**
 * The values with the counted total written to the field (pointers mode on and the alliance known), or the SAME object when nothing changes, so a state
 * update from it can bail out. Pure.
 */
export function withPointerTotal(values: FormValues, field: Pick<FormField, "key" | "alliancePointers">, scouted: PointerAlliance | null, on: boolean): FormValues {
  const config = field.alliancePointers;
  if (!on || !config || scouted === null) return values;
  // a field the entry does not hold (the other alliance role's) stays absent
  if (values[field.key] === undefined) return values;
  const total = pointerTotal(values, field.key, config.items, scouted);
  let next = values[field.key] === total ? values : { ...values, [field.key]: total };
  const toggleKey = config.toggleKey;
  if (toggleKey && next[toggleKey] !== undefined) {
    const on = pointerToggleOn(values, field.key, config.items, scouted);
    if (next[toggleKey] !== on) next = { ...next, [toggleKey]: on };
  }
  return next;
}

/** The values without the private per-item keys: what an entry is submitted with. Returns the same object when there are none. */
export function withoutPointerDetail(values: FormValues): FormValues {
  const keys = Object.keys(values).filter((k) => k.startsWith(POINTER_KEY_PREFIX));
  if (keys.length === 0) return values;
  const next = { ...values };
  for (const k of keys) delete next[k];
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
