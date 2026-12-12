import { BRAND } from "@/config/brand";
import { PROGRAM_IDS } from "@/config/programs/types";
import type { EntryInput, PlatformItem } from "@/lib/platform-changelog/model";
import type { V2Item } from "@/lib/platform-changelog/v2-entry";

// The "CompSocrates v2.2.1" changelog entry: the urgent phone fixes (vault note "Changelog v2.2.1 Draft"; the owner asked for it with the
// commit on 2026-12-12). The editor's "Start from the v2.2.1 template" button (`template.ts`) fills the form from it; nothing is saved until the
// owner presses Save as draft or Publish, so the wording can still change there. Same shape and rules as `v2-1-1-entry.ts`: program tags are
// explicit data, `proof` is a repository path that shows the change and is NOT stored.

export const V2_2_1_VERSION = "v2.2.1";
export const v221Title = () => `${BRAND.name} ${V2_2_1_VERSION}`;

const BOTH = PROGRAM_IDS;
const item = (category: V2Item["category"], text: string, proof: string): V2Item => ({ category, programs: BOTH, text, proof });

export const V2_2_1_ITEMS: readonly V2Item[] = [
  // --- IMPROVED (3) ---
  item("improved", `Top Bar: On a phone, the top bar folds away into a small tab, so pages like Practice Scouting get more room. Tap the tab to bring it back`, "lib/topbar-collapse.ts"), // T-315
  item("improved", `Practice Scouting: On a phone, the match, alliance and robot fit on one line above the video. The rest, and Change Match, are behind an info button`, "components/practice/session-screen.tsx"), // T-313
  item("improved", `Practice Scouting: On a phone, the bar between the video and the form and the Cancel / Next Robot bar take up less room`, "components/practice/scouting-workspace.tsx"), // T-313

  // --- FIXED (2) ---
  item("fixed", `Signing In: Continue with Google works on phones again instead of returning you to the login page`, "lib/auth.tsx"), // T-314
  item("fixed", `Team Switcher: On a phone, the team number stays on one line. The app name in the top bar is hidden on phones to make room`, "components/layout/topbar.tsx"), // T-312
];

/** The entry as the editor sends it (validated by `parseEntryInput`). `proof` is dropped; tags are copied so nothing is shared. */
export function v221EntryInput(dateIso: string): EntryInput {
  const items: PlatformItem[] = V2_2_1_ITEMS.map((i) => ({ category: i.category, text: i.text, programs: [...i.programs] }));
  return { title: v221Title(), version: V2_2_1_VERSION, date: dateIso, programs: [...BOTH], items };
}
