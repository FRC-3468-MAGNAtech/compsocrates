import { BRAND } from "@/config/brand";
import { PROGRAM_IDS } from "@/config/programs/types";
import type { EntryInput, PlatformItem } from "@/lib/platform-changelog/model";
import type { V2Item } from "@/lib/platform-changelog/v2-entry";

// The "CompSocrates v2.2.3" changelog entry: manual match assignments, per match with roles (vault note "Changelog v2.2.3 Draft", T-333).
// The editor's "Start from the v2.2.3 template" button (`template.ts`) fills the form from it; nothing is saved until the owner presses Save as draft
// or Publish, so the wording can still change there (the owner reviews it there, not beforehand: 2026-12-12). Same shape and rules as `v2-1-1-entry.ts`:
// program tags are explicit data, `proof` is a repository path that shows the change and is NOT stored.

export const V2_2_3_VERSION = "v2.2.3";
export const v223Title = () => `${BRAND.name} ${V2_2_3_VERSION}`;

const BOTH = PROGRAM_IDS;
const item = (category: V2Item["category"], text: string, proof: string): V2Item => ({ category, programs: BOTH, text, proof });

export const V2_2_3_ITEMS: readonly V2Item[] = [
  // --- NEW (1) ---
  item("new", `Assignments: Assign a match lets you set each robot’s team, scout and role by hand, even when the match schedule cannot be loaded`, "components/assignments/add-assignment-dialog.tsx"), // T-333 to T-336
];

/** The entry as the editor sends it (validated by `parseEntryInput`). `proof` is dropped; tags are copied so nothing is shared. */
export function v223EntryInput(dateIso: string): EntryInput {
  const items: PlatformItem[] = V2_2_3_ITEMS.map((i) => ({ category: i.category, text: i.text, programs: [...i.programs] }));
  return { title: v223Title(), version: V2_2_3_VERSION, date: dateIso, programs: [...BOTH], items };
}
