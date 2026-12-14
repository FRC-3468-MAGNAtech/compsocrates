import { BRAND } from "@/config/brand";
import { FTC_GAME_DEFINITIONS, FTC_GAME_ID_LIST } from "@/config/games/ftc";
import { resolveRadarSource, type RadarProfile } from "@/config/games/radar";
import { BASE_METRIC_IDS } from "@/lib/achievements/metrics";
import { PRACTICE_METRIC_IDS_BY_PROGRAM } from "@/lib/achievements/practice-game-metrics";
import { FTC_DELETION_ENTRIES } from "@/lib/ftc/deletion-entries";
import { DEFAULT_ROLE_ID } from "@/lib/roles";
import { FTC_JUDGE_BOOK } from "@/lib/ftc/judge-book-awards";
import type { ProgramConfig } from "./types";

/** Pages only the other program has so far. They are hidden here (never greyed out); each one is planned. None now (T-007); the mechanism stays. */
export const FTC_UNAVAILABLE_PATHS: readonly string[] = [];

/** Each FTC game's radar profile (the axes it declares, with its fields' points filled in), by season id. */
const FTC_RADAR: Record<string, RadarProfile> = {};
for (const id of FTC_GAME_ID_LIST) {
  const def = FTC_GAME_DEFINITIONS[id];
  if (def.radar) FTC_RADAR[id.toLowerCase()] = resolveRadarSource(def.label, def.radar, def.fields);
}

export const FTC_PROGRAM: ProgramConfig = {
  id: "ftc",
  brand: {
    label: "FTC",
    fullName: "FIRST Tech Challenge",
    tagline: "Strategic Scouting for FTC Teams",
    description:
      "CompSocrates is the modern scouting platform that helps FIRST Tech Challenge teams make data-driven decisions. Track performance, analyze trends, and dominate the competition.",
    themeColor: BRAND.themeColor,
  },
  event: {
    allianceSize: 2,
    // T-320: FTC teams play no practice matches at competitions (a deliberate difference).
    practiceMatches: false,
    // T-365: FTC Competition Manual Table 13-2 (playoff alliances by Qualification teams).
    playoffAlliances: [{ maxTeams: 10, alliances: 2 }, { maxTeams: 20, alliances: 4 }, { maxTeams: 40, alliances: 6 }, { maxTeams: 64, alliances: 8 }],
    seasonKind: "start-year",
    hasEpa: true,
    // T-234: the 2025-26 season ended with the shared FIRST Championship on 2026-05-02 (owner's default, 2026-12-08), so Best Scout counts BIOBUZZ from then.
    championshipEnds: [{ apiSeason: 2025, date: "2026-05-02" }],
    keyShape: "season-code",
    codeLabel: "Event Code",
    eventCopy: {
      invalidKeyReason: "That isn't an FTC event key (it should be the season, a hyphen and the event code, like 2025-USCALAB).",
      seasonName: "FIRST Tech Challenge",
      teamListSource: "the official FIRST Tech Challenge Events API",
      credits: [{ before: "the official ", name: "FIRST Tech Challenge Events API", href: "https://ftc-events.firstinspires.org/services/API" }],
    },
  },
  firestorePrefix: "programs/ftc/",
  readEstimate: { entries: "scoutEntries", sessions: "practiceSessions", library: "libraryMatches", auditLog: "auditLog", members: "users" },
  unavailablePaths: FTC_UNAVAILABLE_PATHS,
  pagesConnected: true,
  // The shell is mounted, but only the pages listed here have a program-aware data layer: the scout page, Active Events, the Match List, the six other forms and
  // the analytics pages over scout and form entries. Every other path shows "not available yet" inside the shell, so no shared page reads the other program's
  // collections. Add a path here when it is connected.
  connection: {
    paths: [
      "/scout",
      "/event",
      "/assignments",
      "/match-list",
      "/lead-scout-form",
      "/pit-scout-form",
      "/team-strategy-form",
      "/match-strategy-form",
      "/drive-reflection-form",
      "/helper-form",
      "/judge-book",
      "/dashboard",
      "/my-scouting",
      "/people",
      "/account",
      "/profile",
      "/achievements",
      "/recap",
      "/credits",
      "/team-management",
      "/analytics",
      "/analytics/match-scout",
      "/analytics/lead-scout",
      "/analytics/pit-scout",
      "/analytics/team-strategy",
      "/analytics/match-strategy",
      "/analytics/drive-reflection",
      "/analytics/helper",
      "/analytics/pick-list",
      "/practice-scouting",
      "/scout-accuracy",
      "/analytics/match-breakdown",
      "/analytics/teams",
      "/analytics/scout-status",
      "/analytics/team-averages",
      "/analytics/team-breakdown",
      "/analytics/rankings",
      "/admin",
      "/team-settings",
      "/changelog",
      "/events/[eventKey]",
      "/analytics/performance-reliability",
      "/analytics/robot-radar",
      "/analytics/accuracy-verification",
      "/analytics/accuracy-compare",
      "/analytics/match-prediction",
    ],
    features: { assignments: true, subIns: true, practice: true, live: true, lobby: true, library: true, pickList: true, accuracy: true, csvImport: true, changelog: true, applications: true, joinRequests: true, announcements: true, eventLookup: true },
  },
  // Only the tabs whose data layer is ported, in the shared order. Not listed, so they do not exist here: no tab is left out: the platform-owner
  // tabs (Team Applications, Template Review, Recovery included) are in the list. The team's own templates live inside the Forms tab, with public sharing, as in the other program.
  admin: { tabs: ["match-library", "forms", "page-access", "sidebar", "achievements", "recap", "submissions", "entries", "sessions", "match-scout-ids", "practice-session-ids", "rescore", "audit-log", "backups", "account-requests", "applications", "templates", "recovery", "platform-changelog", "platform-credits", "verify-admins", "account-deletions", "read-usage", "setup-check"], platformSettings: true },
  // The shared measures plus the practice-accuracy measures of this program's own games (T-044).
  achievementMetrics: [...BASE_METRIC_IDS, ...PRACTICE_METRIC_IDS_BY_PROGRAM.ftc],
  multiTeam: true,
  // Memberships: the program's own user-document field names (`primaryRole`, `isAdmin`, `fieldTeamIds`; no `roles` array).
  deletion: { entries: FTC_DELETION_ENTRIES },
  judgeBook: FTC_JUDGE_BOOK,
  membership: {
    defaultJoinRole: DEFAULT_ROLE_ID,
    userFields: { role: "primaryRole", roles: null, secondaryRoles: "secondaryRoles", isAdmin: "isAdmin", isOwner: "isOwner", fieldTeamIds: "fieldTeamIds" },
    nameFields: ["name"],
    flows: {
      ownerFields: ["ownerUid"],
      assignableListField: "fieldTeamIdList",
      robotTeamsField: "fieldTeams",
      legacyAdminRole: null,
      leaveExtras: {},
      teamLookup: "idOrJoinCode",
      newTeam: { joinCodeLength: 8, numberField: "number", numberKind: "number" },
      legacyJoinPath: "/api/ftc/team/request-join",
      // T-236: these user documents store the sign-in email too (shown on People, as in the default program; server-written only, see the rules).
      newUser: { storeUid: false, emailField: "email", extras: {}, createOnRequest: false },
      adminFlagLocked: true,
      requests: { layout: "perTeam", collection: "joinRequests", userId: "uid", name: "name", email: null, teamId: null, role: "requestedRole", alsoRole: null, timeKind: "timestamp", approvedExtras: {}, outcomeFields: null },
    },
  },
  library: { scoresRequired: false, importKind: "schedule", scheduledTime: true, editImportedScores: true, backfill: false, placeholderVideoSwitch: false, videoCsv: false },
  practice: { noScoreIsResult: true, liveTileText: "Scout a real, livestreamed FTC match." },
  // FTC has no lead mode of Match Scout (its Lead Scout Form is a separate form), so there is no lead match log to verify junior entries against.
  verification: { leadLogs: false },
  // The practice difficulty cut-offs come from each game's own config (its alliance score thresholds), read by `lib/difficulty.ts` for this program.
  gameDifficulty: Object.fromEntries(FTC_GAME_ID_LIST.map((id) => [id, FTC_GAME_DEFINITIONS[id].thresholds.difficulty])),
  radar: FTC_RADAR,
};
