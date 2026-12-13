import { BRAND } from "@/config/brand";
import { PROGRAM_IDS, type ProgramId } from "@/config/programs/types";
import type { EntryInput, PlatformItem } from "@/lib/platform-changelog/model";
import type { V2Item } from "@/lib/platform-changelog/v2-entry";

// The "CompSocrates v2.2.5" changelog entry: next assignment, the match check, duplicate entries, the end-of-match counts in Endgame, the table sort,
// the Analytics button order and the SF / F match levels (vault note "Changelog v2.2.5 Draft", T-347 to T-352, T-358, T-359, T-366, T-367). Same shape and rules as the earlier entries: the editor's "Start from the v2.2.5 template"
// button (`template.ts`) fills the form; nothing is saved until the owner presses Save as draft or Publish. `proof` is NOT stored.

export const V2_2_5_VERSION = "v2.2.5";
export const v225Title = () => `${BRAND.name} ${V2_2_5_VERSION}`;

const BOTH = PROGRAM_IDS;
const FTC_ONLY: readonly ProgramId[] = ["ftc"];
const item = (category: V2Item["category"], programs: readonly ProgramId[], text: string, proof: string): V2Item => ({ category, programs, text, proof });

export const V2_2_5_ITEMS: readonly V2Item[] = [
  // --- NEW (1) ---
  item("new", BOTH, `Match Scout: a warning (and "Submit anyway?") when the robot is not in the match on the Match List or the assignments, or is not the robot you are assigned`, "lib/scheduler/match-check.ts"), // T-348
  // --- IMPROVED (6) ---
  item("improved", BOTH, `Duplicate entries: when a robot is scouted more than once in a match, the first entry is used and the others are left out of stats and the Analytics tables`, "lib/analytics/duplicates.ts"), // T-349, T-351
  item("improved", FTC_ONLY, `Match Scout: "In your Hive cell at the end" and "In your Garden at the end" are now in Endgame; their points still count in Teleop`, "config/games/ftc/biobuzz.ts"), // T-350
  item("improved", BOTH, `Analytics tables: rows with the same value (such as the same accuracy) are ordered by match, alliance and scout name`, "lib/analytics/table-sort.ts"), // T-352
  item("improved", BOTH, `Assignments: matches are listed by level (Practice, Qualification, Semi-Finals, Finals), then by number; bracket matches show as SF and only the final series as F`, "lib/scout-status/categories.ts"), // T-358, T-359
  item("improved", BOTH, `Matches: playoff matches show as SF (the bracket) or F (the final series) across Analytics, Accuracy Verification, the Dashboard, Rescore and Match Scout`, "lib/events/finals-registry.ts"), // T-366
  item("improved", BOTH, `Analytics: the Accuracy Verification button now comes before Accuracy Compare`, "lib/nav.ts"), // T-367
  // --- FIXED (1) ---
  item("fixed", BOTH, `Match Scout: the next assignment moves on as soon as anyone scouts that match, so scouts are no longer sent to a match that is already over`, "lib/dashboard/insights.ts"), // T-347
];

/** The entry as the editor sends it (validated by `parseEntryInput`). `proof` is dropped; tags are copied so nothing is shared. */
export function v225EntryInput(dateIso: string): EntryInput {
  const items: PlatformItem[] = V2_2_5_ITEMS.map((i) => ({ category: i.category, text: i.text, programs: [...i.programs] }));
  return { title: v225Title(), version: V2_2_5_VERSION, date: dateIso, programs: [...BOTH], items };
}
