import type { FormValues } from "@/lib/forms/types";

/**
 * Entries stored before T-043 hold Bottom Nectar as an on/off toggle (`flowerBottomNectar`, worth 5 once); it is now a count of owned flowers that have it
 * (`flowerBottomNectarCount`, 5 each). An old entry is read as having a count of 1 when it was on and 0 when it was off, so analytics, the radar, exports,
 * the entry editor and any rescore see the count and an old entry keeps scoring the same 5 points. The stored entry is never rewritten, the old key stays
 * on it, and the owned-flower count and the per-flower owners stay absent ("not recorded"; no guess). A new entry carries the count and never the old key.
 * Returns the SAME object when there is nothing to fill.
 */
export function fillLegacyBottomNectar(values: FormValues): FormValues {
  if (values.flowerBottomNectarCount !== undefined) return values;
  const old = values.flowerBottomNectar;
  if (typeof old !== "boolean") return values;
  return { ...values, flowerBottomNectarCount: old ? 1 : 0 };
}
