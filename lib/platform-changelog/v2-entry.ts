import { BRAND } from "@/config/brand";
import { PROGRAM_IDS, type ProgramId } from "@/config/programs/types";
import type { ChangeType } from "@/lib/changelog";
import type { EntryInput, PlatformItem } from "@/lib/platform-changelog/model";

// The approved "CompSocrates v2.1.0" changelog entry (the owner's final wording; first approved as v2.0.0, relabelled v2.1.0 by the owner on
// 2026-12-08, T-219), in ONE module, used by the seed script (`seed.ts`, `scripts/seed-changelog-draft.ts`); its editor template was removed (T-325, a published version).
// The later entries import its `V2Item` type. Program tags are explicit
// DATA on each item (not computed): a program id here is a tag value, never something a component compares. `proof` is a repository path that shows the
// feature in the code (the test checks the file exists); it is NOT part of the stored entry.

export const V2_VERSION = "v2.1.0";
export const v2Title = () => `${BRAND.name} ${V2_VERSION}`;

/** The entry-level default tags: every program. */
export const V2_DEFAULT_PROGRAMS: readonly ProgramId[] = PROGRAM_IDS;

export type V2Item = {
  category: ChangeType;
  text: string;
  /** Explicit tags: both programs, or the one program the item is for. */
  programs: readonly ProgramId[];
  /** A file in the repository that shows the feature (or, for a removed one, the current state). Not stored. */
  proof?: string;
};

const BOTH: readonly ProgramId[] = PROGRAM_IDS;
const FRC_ONLY: readonly ProgramId[] = ["frc"];
const FTC_ONLY: readonly ProgramId[] = ["ftc"];

const item = (category: ChangeType, programs: readonly ProgramId[], text: string, proof?: string): V2Item => ({ category, programs, text, ...(proof ? { proof } : {}) });

export const V2_ITEMS: readonly V2Item[] = [
  // --- NEW (39) ---
  item("new", BOTH, `FIRST Tech Challenge: CompSocrates now supports FTC as well as FRC. Pick your program on the landing page and switch between them any time`, "config/programs/ftc.ts"),
  item("new", BOTH, `Redesign: a new look and layout across the whole site`),
  item("new", BOTH, `Sidebar Customization: admins can rearrange, rename, hide, and group sidebar pages for their team (Admin Panel > Sidebar). By default, all forms are under one "Forms" menu`, "components/admin/sidebar-panel.tsx"),
  item("new", BOTH, `Achievements: a new Achievements page with progress bars. Admins can create, rename, and hide achievements (Admin Panel > Achievements)`, "components/admin/achievements-panel.tsx"),
  item("new", BOTH, `Form Seasons: every form has a season dropdown, and forms are named by their game, like "REBUILT Match Scout Form"`, "lib/forms/form-display-name.ts"),
  item("new", BOTH, `Form Submissions: admins can turn off submitting for the whole team or for a single season (Admin Panel > Form Submissions)`, "components/admin/submission-controls-panel.tsx"),
  item("new", BOTH, `Archived Events: archive past events in Active Events so they stop cluttering your pickers, and restore them any time (admins only)`, "components/event/archived-events-section.tsx"),
  item("new", BOTH, `My Scouting: a page for your own scouting, with filters that only list your roles and events, and a Game select`, "app/(app)/[program]/my-scouting/page.tsx"),
  item("new", BOTH, `Changelog: one changelog for the whole site, with each change tagged FRC or FTC and a "Show all programs" option`, "app/(app)/[program]/changelog/page.tsx"),
  item("new", BOTH, `Credits: one Credits page for the whole site, reachable from the landing page without signing in`, "app/(marketing)/credits/page.tsx"),
  item("new", FRC_ONLY, `CHARGED UP: the 2023 game is now available in forms, Practice Scouting, and Analytics`, "config/games/charged-up.ts"),
  item("new", BOTH, `Match Prediction: a new analytics page that estimates how a match may play out from your team's scouted stats`, "app/(app)/[program]/analytics/match-prediction/page.tsx"),
  item("new", BOTH, `Team Communication: post announcements, strategy notes, and match alerts for your team (Team Management)`, "components/announcements/announcements-panel.tsx"),
  item("new", FTC_ONLY, `BIOBUZZ Scouting: Match Scout Form, scoring, and Analytics for the BIOBUZZ game`, "config/games/ftc/biobuzz.ts"),
  item("new", FTC_ONLY, `Hive and Garden Roles: when both scouts of an alliance are assigned, one records the Hive and Flower objectives and the other records the Garden objectives, picked automatically each match`, "lib/forms/alliance-role.ts"),
  item("new", FTC_ONLY, `Scouting Forms: Match Scout, Pit Scout, Team Strategy, Match Strategy, Drive Reflection, Helper, and Lead Scout Forms, each with a notes panel`, "app/(app)/[program]/pit-scout-form/page.tsx"),
  item("new", FTC_ONLY, `Practice Scouting: solo, live, and lobby practice, with accuracy scores once a match has an official score`, "components/practice/lobby/lobby-flow.tsx"),
  item("new", FTC_ONLY, `Scout Accuracy: accuracy scores from practice scouting`, "app/(app)/[program]/scout-accuracy/page.tsx"),
  item("new", FTC_ONLY, `Analytics: a page for every form (Match Scout, Lead Scout, Pit Scout, Team Strategy, Match Strategy, Drive Reflection, and Helper), plus Team Averages, Team Breakdown, Match Breakdown, Rankings, Pick List, Scout Status, Robot Radar, Performance Reliability, Accuracy Verification, and Compare`, "app/(app)/[program]/analytics/page.tsx"),
  item("new", FTC_ONLY, `Events: Active Events, Assignments, and Match List with FTC schedules, plus a page for every event`, "app/(app)/[program]/match-list/page.tsx"),
  item("new", FTC_ONLY, `Match Library: admins can add practice matches by hand or import them from the FTC schedule, and enter official scores (Admin Panel > Match Library)`, "components/admin/match-library-panel.tsx"),
  item("new", FTC_ONLY, `Field Teams: manage more than one robot team under your FTC team, assign members to each, and switch between them (Team Settings)`, "components/team/account-teams-section.tsx"),
  item("new", FTC_ONLY, `Join Requests: admins can approve or deny people joining with a team code (Team Management)`, "data/ftc/join-requests.ts"),
  item("new", FTC_ONLY, `Admin Panel: Forms and templates, Page Access, Sidebar, Achievements, Form Submissions, Entries, Sessions, Match Scout IDs, Practice Session IDs, Rescore, Audit Log, Backups, Team Applications, and Setup Check`, "config/programs/ftc.ts"),
  item("new", FTC_ONLY, `Team Tools: Sub-ins, a Judge Book with FTC award categories, ownership transfer (Team Settings), and re-scouting to check scout accuracy`, "config/programs/ftc.ts"),
  // Added 2026-12-09 (T-237, the owner approved the v2.1.0 draft in the vault note "Changelog v2.1.0 Draft": N1 to N14, I1 to I9, F1 and F2).
  item("new", BOTH, `Event Recap: a story of your season for each game (REBUILT, REEFSCAPE, BIOCORE, BIOBUZZ), with your events, forms, scouting, practice, judging, and awards. It opens when that season ends, and recaps of earlier seasons are open too`, "app/(app)/[program]/recap/page.tsx"),
  item("new", BOTH, `Recap Sharing: share your recap with chosen teammates, or turn on a link that members of your team can open. Pick which parts to share, make a new link, or stop sharing at any time. Teammates can view it but not share it again`, "components/recap/recap-share-dialog.tsx"),
  item("new", BOTH, `Recap Settings: admins set when each season ends, which older games' practice counts toward a season, and the awards the team won (Admin Panel > Recap). Judge Book editors can also add awards under Judge Book > Awards`, "components/recap/recap-awards-host.tsx"),
  item("new", BOTH, `Best Scout: a ranking of your team's scouts by accuracy, practice, and scouting, with a winner each season. Standings reset after each season's Championship (Achievements, My Scouting, and Scout Accuracy for staff)`, "lib/achievements/showcase-data.ts"),
  item("new", BOTH, `Recommend a Scout: staff can recommend a scout from Scout Accuracy, which counts toward Best Scout`, "lib/achievements/showcase.ts"),
  item("new", BOTH, `Guest Scouts: a Guest Scout role for outreach visitors, with its own Guest Scout Accuracy page, reachable from Scout Accuracy`, "app/(app)/[program]/scout-accuracy/guests/page.tsx"),
  item("new", BOTH, `Team Mentor: a new role for mentors`, "lib/roles.ts"),
  item("new", BOTH, `Team Coach Powers: team admins can give each Team Coach their own set of extra powers`, "lib/roles.ts"),
  item("new", BOTH, `One Profile: one profile for each person across FRC and FTC, with FRC and FTC buttons to switch between your stats`, "scripts/merge-program-profiles.ts"),
  item("new", BOTH, `Fonts and Custom Themes: pick a font, use the Legacy themes from the old site, or make your own theme with solid or gradient colors in light and dark. Your font and themes follow your account`, "components/theme/font-picker.tsx"),
  item("new", BOTH, `App Testing: admins can submit test entries under "App Testing". They never count toward real stats and only admins see them`, "lib/form-entries.ts"),
  item("new", BOTH, `Whole-Alliance Re-scouting: re-scout a whole alliance as practice and check it against the official score. A failed re-scout is flagged, and that alliance's data is left out of stats, Scout Accuracy, and Best Scout. When you finish a re-scout you see its accuracy right away, with a link to a field-by-field comparison. Accuracy Compare lists every finished re-scout`, "lib/analytics/rescout-flow.ts"),
  item("new", BOTH, `Practice Verification: practice sessions are now verified like real event matches. A session that fails is left out of practice accuracy and stats. A practice re-scout also shows, robot by robot, how closely it matched the session it checks`, "lib/analytics/accuracy-verification.ts"),
  item("new", BOTH, `Judge Book Awards: put each card under one or more awards, filter by award, and get questions to prepare for each award. Members who aren't admins can edit it if given access`, "components/judge-book/award-sections.tsx"),

  // --- IMPROVED (28) ---
  item("improved", BOTH, `Themes: new solid and gradient themes with light and dark modes, plus more pride flag gradients (20 in all). Flags have one color set, so they have no light or dark mode`, "lib/themes.ts"),
  item("improved", BOTH, `Page Access: every page is listed for every role, and a new "All Members" chart shows each member's access at a glance (admins only)`, "components/page-access/members-matrix.tsx"),
  item("improved", BOTH, `Form Builder: now in Admin Panel > Forms, where you can create or edit forms and save them as templates`, "components/forms/builder/builder.tsx"),
  item("improved", BOTH, `Profile Visibility: team admins can now see every profile on their team, regardless of its visibility setting`, "lib/profile/admins-see-all.ts"),
  item("improved", BOTH, `All Events: Analytics "All Events" now combines only the events of the selected game, so different games never mix`, "components/analytics/event-multiselect.tsx"),
  item("improved", BOTH, `Event Names: events now show their full name and year, like "Arkansas Regional 2026"`, "lib/events/names.ts"),
  item("improved", BOTH, `Analytics Events: opens on the first event of the current game's season, shows a check next to the selected event, and skips games that aren't set up yet`, "lib/analytics/event-defaults.ts"),
  item("improved", BOTH, `Analytics Tables: long text wraps inside its column, Session IDs are shortened with a copy button, and pinned headers no longer show text scrolling behind them`, "components/analytics/data-table.tsx"),
  item("improved", BOTH, `Analytics Buttons: Table and Summary now show their icons beside the text`, "components/analytics/form-analytics-page.tsx"),
  item("improved", BOTH, `Dropdowns: long lists now scroll instead of running off the screen`, "components/ui/select.tsx"),
  item("improved", BOTH, `Navigation: pages now open at the top`, "components/layout/scroll-to-top.tsx"),
  item("improved", BOTH, `Forms: on large screens, the notes box stays beside the form`, "components/forms/sticky-notes-panel.tsx"),
  item("improved", BOTH, `Landing Page: the FRC and FTC choices are at the top, and signed-in users no longer see Log In and Sign Up`, "components/marketing/auth-actions.tsx"),
  item("improved", BOTH, `Phones: larger tap targets, and dialogs open from the bottom of the screen`, "components/ui/dialog.tsx"),
  item("improved", BOTH, `Sign Out: your theme now clears when you sign out`, "components/theme/theme-provider.tsx"),
  item("improved", FRC_ONLY, `REBUILT Match Scout Form: new optional "Attempted climb" check, so Climb Reliability in Robot Radar has data to show`, "lib/forms/builtin-rebuilt.ts"),
  item("improved", BOTH, `EPA: the Pick List's EPA is now calculated the same way as Statbotics`, "lib/epa/index.ts"),
  item("improved", BOTH, `Program Switch: switching between FRC and FTC keeps you on the same page`, "components/program/program-switcher.tsx"),
  item("improved", BOTH, `Past Team Members: now listed in Team Management too`, "components/assignments/past-members-section.tsx"),
  item("improved", BOTH, `People: each person has one name in both programs, and their email shows in FTC too`, "app/(app)/[program]/people/page.tsx"),
  item("improved", BOTH, `Practice Scouting: opens on All events`, "app/(app)/[program]/practice-scouting/page.tsx"),
  item("improved", BOTH, `Analytics: excluded rows are struck through`, "components/analytics/data-table.tsx"),
  item("improved", FTC_ONLY, `Team Forms: FTC team forms can be shared as official templates`, "lib/server/templates.ts"),
  item("improved", FTC_ONLY, `Garden Flowers: the Flower switch shows as locked until a match is picked`, "components/scout/alliance-pointers-panel.tsx"),
  item("improved", BOTH, `Support: the footer's Buy Me a Coffee link now opens the team's donation page`, "config/platform.ts"),
  // Added 2026-12-09 (the v2.1.1 nitpicks T-241 to T-243, resolved before the release; the owner asked for them in this entry).
  item("improved", BOTH, `Footer: every footer link is now underlined, so they all look alike`, "components/layout/site-footer.tsx"),
  item("improved", BOTH, `Legacy Themes: now listed after the Gradients and Pride themes in Settings > Appearance, with a note that they also bring back the old look and style of the site`, "lib/themes.ts"),
  // Added 2026-12-11 (T-286, owner-approved: the read-reduction work built after the approved draft).
  item("improved", BOTH, `Faster Loading: Analytics, People, and the Practice Scouting match picker load from one shared copy of your team's data, which uses far fewer database reads. "Updated N min ago" shows how fresh it is, and Refresh gets the newest data`, "components/snapshot/snapshot-freshness.tsx"),

  // --- FIXED (5) ---
  item("fixed", BOTH, `Assignments now show an event's name instead of its code`, "app/(app)/[program]/assignments/page.tsx"),
  item("fixed", BOTH, `Judge Book: the add and edit dialogs now scroll on small screens`, "components/judge-book/create-dialog.tsx"),
  item("fixed", BOTH, `Attendance: ticking the attendance checklist now counts as attended`, "lib/event-attendance.ts"),
  // Added 2026-12-11 (T-286, owner-approved: the T-265 re-scout comparison fix).
  item("fixed", FRC_ONLY, `REBUILT Re-scouts: the field-by-field comparison shows one Fuel row per period, whether the Fuel was timed or typed in, and keeps the Missed Fuel rows`, "lib/games/rebuilt.ts"),
  item("fixed", BOTH, `Re-scout Comparison: a row's difference never shows more than 100%`, "lib/games/common.ts"),

  // --- REMOVED (5) --- (a removed item's proof is the file that shows the current state; the removal itself is proved by absence, see vault/CHANGELOG_V2_RESULTS)
  item("removed", BOTH, `Profile Pictures: uploading your own photo was removed; pick your initials, your Google picture or a preset`, "lib/avatar/model.ts"),
  item("removed", BOTH, `Team Creation: teams can't be created directly in either program. A new team applies and is approved by the platform owner, and people then join an existing team with its code`, "lib/team-setup.ts"),
  item("removed", BOTH, `Account Settings: Change Email, Delete Account, Leave Team, and Cookie Preferences are not in this release`, "app/(app)/[program]/account/page.tsx"),
  item("removed", BOTH, `Admin Panel: the Blue Alliance key page and the Default Dashboard, Simulated Date/Time, and Owner User Management cards are gone`),
  item("removed", BOTH, `Themes: your saved theme resets to Team Colors. Pick another in Account Settings`, "lib/themes.ts"),
];

/** The entry as the editor and the seed script send it (validated by `parseEntryInput`). `proof` is dropped; tags are copied so nothing is shared. */
export function v2EntryInput(dateIso: string): EntryInput {
  const items: PlatformItem[] = V2_ITEMS.map((i) => ({ category: i.category, text: i.text, programs: [...i.programs] }));
  return { title: v2Title(), version: V2_VERSION, date: dateIso, programs: [...V2_DEFAULT_PROGRAMS], items };
}
