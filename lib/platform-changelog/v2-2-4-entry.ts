import { BRAND } from "@/config/brand";
import { PROGRAM_IDS } from "@/config/programs/types";
import type { EntryInput, PlatformItem } from "@/lib/platform-changelog/model";
import type { V2Item } from "@/lib/platform-changelog/v2-entry";

// The "CompSocrates v2.2.4" changelog entry: hand-entered official scores, teams from matches assigned by hand and the Assign a match fix (vault note "Changelog v2.2.4 Draft", T-337 to T-346).
// The editor's "Start from the v2.2.4 template" button (`template.ts`) fills the form from it; nothing is saved until the owner presses Save as draft
// or Publish, so the wording can still change there (the owner reviews it there, not beforehand: 2026-12-12). Same shape and rules as `v2-entry.ts`:
// program tags are explicit data, `proof` is a repository path that shows the change and is NOT stored.

export const V2_2_4_VERSION = "v2.2.4";
export const v224Title = () => `${BRAND.name} ${V2_2_4_VERSION}`;

const BOTH = PROGRAM_IDS;
const item = (category: V2Item["category"], text: string, proof: string): V2Item => ({ category, programs: BOTH, text, proof });

export const V2_2_4_ITEMS: readonly V2Item[] = [
  // --- NEW (1) ---
  item("new", `Rescore: admins can enter a match’s official score by hand when it cannot be loaded, so accuracy is still calculated; each score can be excluded, removed or recalculated`, "components/admin/hand-scores-panel.tsx"), // T-339, T-341 to T-344
  // --- IMPROVED (1) ---
  item("improved", `Match Scout: a match assigned by hand fills in its teams on the form and in the match list, even when the schedule cannot be loaded`, "lib/scheduler/known-matches.ts"), // T-337, T-340
  // --- FIXED (1) ---
  item("fixed", `Assignments: Assign a match no longer clears what you typed when you change the match number`, "components/assignments/add-assignment-dialog.tsx"), // T-346
];

/** The entry as the editor sends it (validated by `parseEntryInput`). `proof` is dropped; tags are copied so nothing is shared. */
export function v224EntryInput(dateIso: string): EntryInput {
  const items: PlatformItem[] = V2_2_4_ITEMS.map((i) => ({ category: i.category, text: i.text, programs: [...i.programs] }));
  return { title: v224Title(), version: V2_2_4_VERSION, date: dateIso, programs: [...BOTH], items };
}
