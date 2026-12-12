import { BRAND } from "@/config/brand";
import { PROGRAM_IDS } from "@/config/programs/types";
import type { EntryInput, PlatformItem } from "@/lib/platform-changelog/model";
import type { V2Item } from "@/lib/platform-changelog/v2-entry";

// The approved "CompSocrates v2.1.1" changelog entry (the owner approved the vault note "Changelog v2.1.1 Draft" on 2026-12-11, before the
// checklist ticks, so it could ship with the release). The editor's "Start from the v2.1.1 template" button (`template.ts`) fills the form from
// it; nothing is saved until the owner presses Save. Same shape and rules as `v2-entry.ts`: program tags are explicit data, `proof` is a repository
// path that shows the change and is NOT stored.

export const V2_1_1_VERSION = "v2.1.1";
export const v211Title = () => `${BRAND.name} ${V2_1_1_VERSION}`;

const BOTH = PROGRAM_IDS;
const item = (category: V2Item["category"], text: string, proof: string): V2Item => ({ category, programs: BOTH, text, proof });

export const V2_1_1_ITEMS: readonly V2Item[] = [
  // --- NEW (3) ---
  item("new", `Profile Pictures: 53 more presets, including animals, paws and a red panda`, "lib/profile/config.ts"), // T-261
  item("new", `Profile Pictures: Make your own from any icon, with your own background and icon colors`, "lib/avatar/custom.ts"), // T-262
  item("new", `Roles: A Test Account role for the team's test accounts (its own permissions come later)`, "lib/roles.ts"), // T-268

  // --- IMPROVED (3) ---
  item("improved", `Profiles: Show the whole join date. People who joined before join dates were recorded now say so instead of showing "Oct 2026"`, "lib/profile/format.ts"), // T-257, T-258
  item("improved", `Analytics Tables: The Event column shows event names instead of event codes`, "components/analytics/data-table.tsx"), // T-267
  item("improved", `Admin Panel: Every tab is now its own page, and the Admin Panel opens on an overview`, "app/(app)/[program]/admin/[tab]/page.tsx"), // T-266

  // --- FIXED (4) ---
  item("fixed", `Profile Pictures: Your picture now matches in both programs, on your profile and in the sidebar`, "lib/server/identity-sync.ts"), // T-259
  item("fixed", `People and Profiles: When the team list can't be loaded, the page says so instead of "We couldn't find that person" or an empty list`, "components/profile/profile-view.tsx"), // T-260
  item("fixed", `Pride Themes: The Intersex and Pansexual backgrounds show only their flag's colors, with no extra colors where the colors meet`, "lib/theme-gradient.ts"), // T-263, T-264
  item("fixed", `Analytics Tables: The "Us" tag no longer squeezes the team number onto two lines`, "lib/analytics/game-schema.ts"), // T-271
];

/** The entry as the editor sends it (validated by `parseEntryInput`). `proof` is dropped; tags are copied so nothing is shared. */
export function v211EntryInput(dateIso: string): EntryInput {
  const items: PlatformItem[] = V2_1_1_ITEMS.map((i) => ({ category: i.category, text: i.text, programs: [...i.programs] }));
  return { title: v211Title(), version: V2_1_1_VERSION, date: dateIso, programs: [...BOTH], items };
}
