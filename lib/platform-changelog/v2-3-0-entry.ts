import { BRAND } from "@/config/brand";
import { PROGRAM_IDS } from "@/config/programs/types";
import type { EntryInput, PlatformItem } from "@/lib/platform-changelog/model";
import type { V2Item } from "@/lib/platform-changelog/v2-entry";

// The "CompSocrates v2.3.0" changelog entry (was v2.2.6): the scout grade, left-out matches, Best Scout in each scout's details and the hand-added match
// re-scouts (vault note "Changelog v2.3.0 Draft", T-377 to T-379; approved by the owner 2026-12-13). Same shape and rules as the earlier entries: the
// editor's "Start from the v2.3.0 template" button (`template.ts`) fills the form; nothing is saved until the owner presses Save as draft or Publish.
// `proof` is NOT stored. The tasks moved in from v2.X.X get their lines here once approved.

export const V2_3_0_VERSION = "v2.3.0";
export const v230Title = () => `${BRAND.name} ${V2_3_0_VERSION}`;

const BOTH = PROGRAM_IDS;
const item = (category: V2Item["category"], text: string, proof: string): V2Item => ({ category, programs: BOTH, text, proof });

export const V2_3_0_ITEMS: readonly V2Item[] = [
  // --- NEW (1) ---
  item("new", `Scout Accuracy: a Grade button in Real Event gives each scout an estimated grade out of 100 for one competition, with the reasons, for admins and Team Coaches`, "lib/scout-stats/grade-estimate.ts"), // T-377
  // --- IMPROVED (2) ---
  item("improved", `Scout Accuracy: admins and Team Coaches can leave chosen matches out of Real Event accuracy and the grade (saved in their browser)`, "lib/scout-stats/grade-left-out.ts"), // T-377
  item("improved", `Scout Accuracy: a scout's Best Scout rank and the Recommend button are in that scout's details, in place of the separate panels`, "components/achievements/scout-best-scout.tsx"), // T-378
  // --- FIXED (1) ---
  item("fixed", `Accuracy Verification: re-scouts of matches added by hand are now found and judged`, "lib/analytics/rescout-compare.ts"), // T-379
];

/** The entry as the editor sends it (validated by `parseEntryInput`). `proof` is dropped; tags are copied so nothing is shared. */
export function v230EntryInput(dateIso: string): EntryInput {
  const items: PlatformItem[] = V2_3_0_ITEMS.map((i) => ({ category: i.category, text: i.text, programs: [...i.programs] }));
  return { title: v230Title(), version: V2_3_0_VERSION, date: dateIso, programs: [...BOTH], items };
}
