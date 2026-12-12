import { storageKey } from "@/config/brand";
import type { FormField, FormValues, MapPoint } from "@/lib/forms/types";

// The field map (T-290): an overhead map of the field with numbered items (a game's flowers), drawn from the game config. Its points are fractions of the
// field as the AUDIENCE sees it (x left to right, y from the rear wall to the audience wall). A scout sees it turned so their own side is at the bottom; where
// they sit is a device preference, picked once and remembered. The numbers stay with the items, so every scout's "Flower 2" is the same flower.
// The field stores one count per item: what the scouted robot put there.

export type Seat = "audience" | "red" | "far" | "blue";

/** The seats a scout can pick, in order around the field, with the quarter turns (clockwise) that put that side at the bottom of the map. */
export const SEATS: readonly { id: Seat; label: string; turns: 0 | 1 | 2 | 3 }[] = [
  { id: "audience", label: "Audience side", turns: 0 },
  // the red alliance area is on the audience's left: from the red side, the red wall is nearest, so the map turns a quarter counterclockwise (3 clockwise)
  { id: "red", label: "Red alliance side", turns: 3 },
  { id: "far", label: "Far side (behind the field)", turns: 2 },
  { id: "blue", label: "Blue alliance side", turns: 1 },
];

export const isSeat = (v: unknown): v is Seat => SEATS.some((s) => s.id === v);

/** A point as the scout at `seat` sees it (each quarter turn clockwise maps (x, y) to (1 - y, x)). */
export function turnPoint(p: MapPoint, seat: Seat): MapPoint {
  const turns = SEATS.find((s) => s.id === seat)?.turns ?? 0;
  let { x, y } = p;
  for (let i = 0; i < turns; i++) [x, y] = [1 - y, x];
  return { x, y };
}

/** A rectangle (`x`, `y` its top-left corner) as the scout at `seat` sees it: its corners turned, then the box around them. */
export function turnRect(r: { x: number; y: number; w: number; h: number }, seat: Seat): { x: number; y: number; w: number; h: number } {
  const a = turnPoint({ x: r.x, y: r.y }, seat);
  const b = turnPoint({ x: r.x + r.w, y: r.y + r.h }, seat);
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

/** The most one item's count may hold (far above any real game's count; it only stops a runaway tap). */
export const FIELD_MAP_MAX_COUNT = 99;

/** The counts cleaned: one whole number 0 or more per item (missing ones are 0, extra ones dropped). */
export function coerceFieldMap(field: Pick<FormField, "mapItems">, raw: unknown): number[] {
  const n = field.mapItems?.length ?? 0;
  const list = Array.isArray(raw) ? raw : [];
  return Array.from({ length: n }, (_, i) => {
    const v = Number(list[i]);
    return Number.isFinite(v) ? Math.min(FIELD_MAP_MAX_COUNT, Math.max(0, Math.round(v))) : 0;
  });
}

/** The first field map of a form, or null. */
export function fieldMapOf(form: { sections: readonly { fields: readonly FormField[] }[] }): FormField | null {
  for (const s of form.sections) for (const f of s.fields) if (f.type === "fieldMap" && (f.mapItems?.length ?? 0) > 0) return f;
  return null;
}

/** The values with one item's count set (the rest kept). */
export function withMapCount(values: FormValues, field: Pick<FormField, "key" | "mapItems">, item: number, count: number): FormValues {
  const next = coerceFieldMap(field, values[field.key]);
  if (item < 1 || item > next.length) return values;
  next[item - 1] = count;
  return { ...values, [field.key]: coerceFieldMap(field, next) };
}

const SEAT_KEY = storageKey("map-seat");

type PrefStorage = Pick<Storage, "getItem" | "setItem">;

/** Where this device's scout sits (the audience side when nothing is stored or storage is unavailable). */
export function readSeat(storage: PrefStorage | null): Seat {
  try {
    const v = storage?.getItem(SEAT_KEY);
    return isSeat(v) ? v : "audience";
  } catch {
    return "audience";
  }
}

export function writeSeat(storage: PrefStorage | null, seat: Seat): void {
  try {
    storage?.setItem(SEAT_KEY, seat);
  } catch {
    // storage full or blocked: the choice still holds for this visit
  }
}
