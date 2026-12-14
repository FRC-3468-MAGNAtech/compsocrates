import { BRAND } from "@/config/brand";
import { PROGRAM_IDS } from "@/config/programs/types";
import type { EntryInput, PlatformItem } from "@/lib/platform-changelog/model";
import type { V2Item } from "@/lib/platform-changelog/v2-entry";

// The "CompSocrates v2.3.0" changelog entry: every v2.3.0 task built (vault note "Changelog v2.3.0 Draft"). Same shape and rules as the earlier entries:
// the editor's "Start from the v2.3.0 template" button (`template.ts`) fills the form; nothing is saved until the owner presses Save as draft or Publish,
// and the owner edits the wording there (no approval step, owner 2026-12-12). `proof` is NOT stored. The demo line does not say how the demo is opened.

export const V2_3_0_VERSION = "v2.3.0";
export const v230Title = () => `${BRAND.name} ${V2_3_0_VERSION}`;

const BOTH = PROGRAM_IDS;
const item = (category: V2Item["category"], text: string, proof: string): V2Item => ({ category, programs: BOTH, text, proof });
const ftc = (category: V2Item["category"], text: string, proof: string): V2Item => ({ category, programs: ["ftc"], text, proof });

export const V2_3_0_ITEMS: readonly V2Item[] = [
  // --- NEW (20) ---
  item("new", `Scout Accuracy: a Grade button in Real Event gives each scout an estimated grade out of 100 for one competition, with the reasons, for admins and Team Coaches`, "lib/scout-stats/grade-estimate.ts"), // T-377
  ftc("new", `BIOBUZZ Match Scout Form: a "Pollen and nectar missed" counter under each hive counter`, "config/games/ftc/biobuzz.ts"), // T-385
  item("new", `Accuracy Compare: a Similarity / Difference toggle (similarity by default)`, "components/analytics/percent-mode-toggle.tsx"), // T-388
  item("new", `Scout Status: hovering a robot nobody scouted shows who it was assigned to, and any sub-in`, "app/(app)/[program]/analytics/scout-status/page.tsx"), // T-370
  item("new", `Scout Status: an "Only assigned matches" button counts only the matches each scout was assigned (or took as a sub-in)`, "lib/scout-status/compute.ts"), // T-372
  item("new", `Admin Panel > Rescore: rescore one session (by its ID) or one real-event match`, "components/admin/rescore-panel.tsx"), // T-317
  item("new", `Profile pictures: Make your own can use a gradient background`, "components/profile/privacy-profile-section.tsx"), // T-381
  item("new", `Profile pictures: Bat and Bee presets`, "components/ui/avatar-icons.ts"), // T-384
  item("new", `Achievements: a popup tells you when you earn an achievement (on Achievements and your profile)`, "components/achievements/earned-notice.tsx"), // T-322
  item("new", `Practice Scouting: leaving in the middle of a robot keeps it on your device; Resume continues at that robot and video time`, "app/(app)/[program]/practice-scouting/page.tsx"), // T-323
  item("new", `Recap: admins can set a separate "Recap opens" day per game, and a person's recap leaves out events from before they joined the team`, "components/recap/awards-view.tsx"), // T-253
  item("new", `Assignments: Edit assignments for the published match schedule: tap a name to change that robot's scout, or tap a match to change its teams, scouts and roles`, "components/assignments/add-assignment-dialog.tsx"), // T-376, T-406
  item("new", `Assignments: Clear schedule for match, pit scouting and team strategy schedules (Undo brings it back)`, "components/assignments/clear-schedule-button.tsx"), // T-285
  ftc("new", `Admin Panel > Sessions: an admin can delete a practice session left in progress or paused`, "components/admin/sessions-panel.tsx"), // T-178
  item("new", `Analytics: a check mark beside a 75%+ accuracy once a re-scout verified that alliance`, "lib/analytics/rescout-checks.ts"), // T-368
  item("new", `Sub-ins: teammates with notifications turned on get a notification when a scout asks for a sub-in`, "app/(app)/[program]/account/page.tsx"), // T-371
  item("new", `Account Settings: a new Notifications panel turns on notifications for this device`, "app/(app)/[program]/account/page.tsx"), // T-371
  item("new", `Test Account role: opens every page except the Admin Panel, has a Team Coach's powers, and everything it saves is kept out of real stats, leaderboards, achievements and recaps`, "lib/roles.ts"), // T-288
  item("new", `Admin Panel > Audit Log: time on site, per person and per day (active time and pages opened)`, "components/admin/audit-log-panel.tsx"), // T-345
  item("new", `Demo sign-in for presentations: the site owner can open the site on another computer as a Demo account for up to an hour, with a guided Presentation path and a sample-data Admin Panel; nothing it saves counts`, "lib/demo/presentation.ts"), // T-393
  // --- IMPROVED (11) ---
  item("improved", `Scout Accuracy: admins and Team Coaches can leave chosen matches out of Real Event accuracy and the grade (saved in their browser)`, "lib/scout-stats/grade-left-out.ts"), // T-377
  item("improved", `Scout Accuracy: a scout's Best Scout rank and the Recommend button are in that scout's details, in place of the separate panels`, "components/achievements/scout-best-scout.tsx"), // T-378
  item("improved", `Scout Accuracy: the scout ratio is scouts / all members`, "components/scout-stats/summary-stats.tsx"), // T-391
  item("improved", `Scout Accuracy: a scout whose alliance passed a re-scout check gets the re-scout's accuracy for those entries when it is higher`, "lib/analytics/rescout-checks.ts"), // T-321
  item("improved", `Achievements: one page and one combined list for both programs; achievements both programs have count your work in both`, "app/(app)/[program]/achievements/page.tsx"), // T-380, T-392
  item("improved", `Re-scout submitted: laid out like the practice result, with each robot's Exemplar and Scout scores and its similarity`, "components/practice/rescout-result.tsx"), // T-387
  item("improved", `Scout Status: with a published schedule, the Status grade counts only the assigned matches each scout scouted`, "lib/scout-status/compute.ts"), // T-395
  item("improved", `Scout Status and Match Breakdown: matches the API has not scored use the scores entered by hand in Admin Panel > Rescore`, "app/(app)/[program]/analytics/match-breakdown/page.tsx"), // T-369
  item("improved", `Active Events: the Known teams panel starts collapsed`, "components/event/known-teams-panel.tsx"), // T-319
  item("improved", `Profile pictures: the color buttons are filled circles`, "components/profile/privacy-profile-section.tsx"), // T-382
  item("improved", `Team Settings: "Admins can see every profile on this team" is now each team's own setting (it was one switch for the whole site)`, "app/(app)/[program]/layout.tsx"), // T-289
  // --- FIXED (9) ---
  item("fixed", `Accuracy Verification: re-scouts of matches added by hand are now found and judged`, "lib/analytics/rescout-compare.ts"), // T-379
  ftc("fixed", `Accuracy Compare: balls counted by hand weigh the same as the same balls in volleys or pushes`, "lib/games/common.ts"), // T-386
  item("fixed", `Scout Status: a match taken as a sub-in moves to the scout who took it, in the target too`, "lib/scout-status/compute.ts"), // T-396
  item("fixed", `Practice Scouting: the match video no longer starts on its own behind the ready screen between robots`, "components/practice/scouting-workspace.tsx"), // T-316
  item("fixed", `Practice Scouting: the form scrolls back to the top for the next robot`, "components/practice/scouting-workspace.tsx"), // T-318
  item("fixed", `Profiles: an event is counted once, however its code is spelled`, "lib/events/event-key.ts"), // T-389
  item("fixed", `Profiles: events imported only for practice scouting no longer count as attended; an event on your attendance list counts when your team scouted it or published a schedule there`, "lib/profile/stats.ts"), // T-390, T-405
  item("fixed", `Assignments: with Show archived events on, the event picker lists the other events under their own heading, above the archived ones`, "lib/events/archive.ts"), // T-404
  ftc("fixed", `Match Scout: the playoff bracket has 2, 4, 6 or 8 alliances, as the competition manual sets by the number of teams`, "lib/events/playoff-brackets.ts"), // T-365
  // --- REMOVED (2) ---
  item("removed", `Scout Status: the Missing assigned column is gone; the Only assigned matches toggle does that job`, "app/(app)/[program]/analytics/scout-status/page.tsx"), // T-397
  ftc("removed", `Practice matches no longer appear anywhere (FTC events have none)`, "app/(app)/[program]/analytics/match-breakdown/page.tsx"), // T-320
];

/** The entry as the editor sends it (validated by `parseEntryInput`). `proof` is dropped; tags are copied so nothing is shared. */
export function v230EntryInput(dateIso: string): EntryInput {
  const items: PlatformItem[] = V2_3_0_ITEMS.map((i) => ({ category: i.category, text: i.text, programs: [...i.programs] }));
  return { title: v230Title(), version: V2_3_0_VERSION, date: dateIso, programs: [...BOTH], items };
}
