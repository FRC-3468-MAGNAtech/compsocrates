import { BRAND } from "@/config/brand";
import { CURRENT_GAME_ID } from "@/config/games";
import { FRC_DELETION_ENTRIES } from "@/data/cs/deletion-entries";
import { BASE_METRIC_IDS } from "@/lib/achievements/metrics";
import { PRACTICE_METRIC_IDS_BY_PROGRAM } from "@/lib/achievements/practice-game-metrics";
import { DEFAULT_ROLE_ID } from "@/lib/roles";
import { FRC_JUDGE_BOOK } from "./judge-book-awards";
import { ADMIN_TAB_IDS, type ProgramConfig } from "./types";

export const FRC_PROGRAM: ProgramConfig = {
  id: "frc",
  brand: {
    label: "FRC",
    fullName: "FIRST Robotics Competition",
    tagline: BRAND.tagline,
    description: BRAND.description,
    themeColor: BRAND.themeColor,
  },
  event: { allianceSize: 3, practiceMatches: true, seasonKind: "calendar", unspecifiedGameId: "reefscape",
    hasEpa: true,
    keyShape: "tba",
    // games with events but no scouting config: the coming game (its 2027 events are registered) and a past one that is not scouted
    otherGames: [
      { apiSeason: 2027, name: "BIOCORE", upcoming: true },
      { apiSeason: 2024, name: "CRESCENDO" },
    ],
    // T-234: REBUILT's Championship ended 2026-05-02 (owner, 2026-12-08), so Best Scout counts BIOCORE from then.
    // T-203: REEFSCAPE's Einstein ended 2025-04-19 (owner, 2026-12-08); a game's recap opens after its date. Best Scout uses the latest date.
    championshipEnds: [
      { apiSeason: 2025, date: "2025-04-19" },
      { apiSeason: 2026, date: "2026-05-02" },
    ],
    codeLabel: "Event Key",
    eventCopy: {
      invalidKeyReason: "That isn't an event key from The Blue Alliance (it should start with the year, like 2026arli).",
      seasonName: "FIRST Robotics",
      teamListSource: "the official FIRST API",
      credits: [
        { before: "", name: "The Blue Alliance", href: "https://www.thebluealliance.com/" },
        { before: "the official ", name: "FIRST API", href: "https://frc-events.firstinspires.org/services/API" },
      ],
    },
  },
  firestorePrefix: "",
  readEstimate: { entries: "scouting", sessions: "practiceSessions", library: "libraryMatches", auditLog: "auditLog", members: "users" },
  unavailablePaths: [],
  pagesConnected: true,
  connection: {
    paths: "all",
    features: { assignments: true, subIns: true, practice: true, live: true, lobby: true, library: true, pickList: true, accuracy: true, csvImport: true, changelog: true, applications: true, joinRequests: true, announcements: true, eventLookup: true },
  },
  // Today's Admin Panel, unchanged: every tab, in this order (the platform-owner tabs and Forms are still gated by who is looking).
  admin: { tabs: ADMIN_TAB_IDS, platformSettings: true },
  // The shared measures plus the practice-accuracy measures of this program's own games (T-044).
  achievementMetrics: [...BASE_METRIC_IDS, ...PRACTICE_METRIC_IDS_BY_PROGRAM.frc],
  multiTeam: false,
  // Memberships: CS's own user-document field names (`role`, `roles`, `isTeamAdmin`).
  deletion: { entries: FRC_DELETION_ENTRIES },
  judgeBook: FRC_JUDGE_BOOK,
  membership: {
    defaultJoinRole: DEFAULT_ROLE_ID,
    userFields: { role: "role", roles: "roles", secondaryRoles: "secondaryRoles", isAdmin: "isTeamAdmin", isOwner: "isOwner" },
    nameFields: ["displayName", "name"],
    flows: {
      ownerFields: ["verifiedOwnerId", "ownerUid"],
      assignableListField: null,
      robotTeamsField: null,
      legacyAdminRole: "coach",
      leaveExtras: { specialRole: null, specialRoles: [] },
      teamLookup: "id",
      newTeam: { joinCodeLength: 6, numberField: "teamNumber", numberKind: "string" },
      legacyJoinPath: "/api/team/join",
      newUser: { storeUid: true, emailField: "email", extras: { profileVisibility: "team", bio: "", photoURL: "", emailVerificationExempt: false, profileComplete: true }, createOnRequest: true },
      adminFlagLocked: false,
      requests: { layout: "flat", collection: "teamJoinRequests", userId: "userId", name: "userName", email: "userEmail", teamId: "teamId", role: "requestedRole", alsoRole: "userRole", timeKind: "ms", approvedExtras: { profileSyncPending: false, profileSyncedAt: "@now" }, outcomeFields: { by: "processedBy", at: "processedAt" } },
    },
  },
  // FRC keeps the skeleton until accuracy exists (CS behavior, unchanged); see the note in components/practice/results-screen.tsx.
  library: { scoresRequired: true, importKind: "played", scheduledTime: false, editImportedScores: false, backfill: true, placeholderVideoSwitch: true, videoCsv: true },
  practice: { noScoreIsResult: false, liveTileText: "Scout a real, livestreamed FRC match." },
  verification: { leadLogs: true },
  // The radar is the hand-built profile of the default game (its numbers are pinned by lib/analytics/robot-radar.golden.test.ts).
  radar: { [CURRENT_GAME_ID.toLowerCase()]: { kind: "rebuilt", name: CURRENT_GAME_ID } },
};
