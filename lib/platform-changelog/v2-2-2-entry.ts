import { BRAND } from "@/config/brand";
import { PROGRAM_IDS } from "@/config/programs/types";
import type { EntryInput, PlatformItem } from "@/lib/platform-changelog/model";
import type { V2Item } from "@/lib/platform-changelog/v2-entry";

// The "CompSocrates v2.2.2" changelog entry: the already-scouted checks of the scout forms (vault note "Changelog v2.2.2 Draft", T-326 to T-332).
// The editor's "Start from the v2.2.2 template" button (`template.ts`) fills the form from it; nothing is saved until the owner presses Save as draft
// or Publish, so the wording can still change there (the owner reviews it there, not beforehand: 2026-12-12). Same shape and rules as `v2-1-1-entry.ts`:
// program tags are explicit data, `proof` is a repository path that shows the change and is NOT stored.

export const V2_2_2_VERSION = "v2.2.2";
export const v222Title = () => `${BRAND.name} ${V2_2_2_VERSION}`;

const BOTH = PROGRAM_IDS;
const item = (category: V2Item["category"], text: string, proof: string): V2Item => ({ category, programs: BOTH, text, proof });

export const V2_2_2_ITEMS: readonly V2Item[] = [
  // --- NEW (2) ---
  item("new", `Pit Scout and Team Strategy: A check marks every team already scouted at this event, so no team is scouted twice`, "components/forms/team-select.tsx"), // T-327, T-332
  item("new", `Match Strategy and Drive Reflection: A check marks every match that already has an entry`, "lib/forms/already-done.ts"), // T-328, T-330

  // --- IMPROVED (2) ---
  item("improved", `Match Scout: Teams already scouted in a match now show a check beside Scouted`, "components/scout/team-picker-dialog.tsx"), // T-326
  item("improved", `Match Strategy and Drive Reflection: The match list shows only your team's matches`, "components/scout/match-picker-dialog.tsx"), // T-329, T-331
];

/** The entry as the editor sends it (validated by `parseEntryInput`). `proof` is dropped; tags are copied so nothing is shared. */
export function v222EntryInput(dateIso: string): EntryInput {
  const items: PlatformItem[] = V2_2_2_ITEMS.map((i) => ({ category: i.category, text: i.text, programs: [...i.programs] }));
  return { title: v222Title(), version: V2_2_2_VERSION, date: dateIso, programs: [...BOTH], items };
}
