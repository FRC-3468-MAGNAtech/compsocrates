// The FTC program's data port for the shared pages (lib/program/data.ts): its reads and writes under programs/ftc/ (data/ftc/), and its games.

import { FTC_GAME_DEFINITIONS, FTC_GAME_ID_LIST, CURRENT_FTC_GAME_ID } from "@/config/games/ftc";
import { FTC_BUILTIN_FORMS, listFtcGamePlugins } from "@/lib/ftc/games";
import type { ProgramData, ProgramSeason } from "@/lib/program/data";
import { addHandScoredMatch, createManualEvent, deleteManualEvent, deleteManualMatches, importSchedule, setMatchesPublished, setMatchScores, setMatchesVideoLink, setMatchVideo, subscribeLibraryEvents, subscribeLibraryMatches, fetchSharedLibraryMatches, updateManualEvent, upsertManualMatches } from "@/data/ftc/library";
import { scheduleInputFromValid } from "@/lib/library/schedule";
import { getEvent } from "@/lib/events/actions";
import { getMatchesForEvent } from "@/lib/events/matches-client";
import { claimSession, deleteSession, getSession, hasCompletedAttempt, subscribeLobbySessions, subscribeOwnPausedSession, subscribeSession, subscribeTeamLiveSessions, subscribeTeamSessions, updateSession } from "@/data/ftc/practice";
import { removePresence, subscribeMatchScouts, subscribeTeamLiveScouts, upsertPresence } from "@/data/ftc/live";
import { claimLobby, heartbeatHost, heartbeatPlayer, joinLobby, leaveLobbyPlayer, markPlayerSubmitted, resetPlayerSubmitted, subscribeLobby, subscribeMyLobby, subscribePlayers, updateLobby } from "@/data/ftc/lobby";
import { ftcDocToFormDoc, ftcDocToFormVersion } from "@/data/ftc/forms";
import { readFtcBackup } from "@/data/ftc/backup";
import { fetchFtcSchedule } from "@/lib/ftc/library-import";
import { ftcDocsToLibraryMatches } from "@/lib/ftc/library";
import { ftcDocsToPracticeSessions } from "@/lib/ftc/practice";
import { ftcDocsToScoutEntries } from "@/data/ftc/scouting";
import { lookupTeamName } from "@/lib/ftc/team-lookup-client";
import { approveJoinRequest, denyJoinRequest, subscribePendingJoinRequests } from "@/data/ftc/join-requests";
import { getFormVersion, getScoutEntriesForEvent, getScoutEntriesForSession, getScoutEntry, getTeamMatchAssignments, subscribeAssignments, subscribeFormDocs, subscribeFormEntries, subscribePickList, subscribeTeamAssignments, subscribeTeamAttendance, subscribeTeamDoc, subscribeTeamMembers, subscribeTeamScoutEntries, subscribeUserProfile } from "@/data/ftc/read";
import {
  adminUpdateFormEntry,
  deleteFormEntry,
  publishAssignments,
  publishTeamAssignments,
  swapAssignmentSlot,
  undoAssignments,
  undoTeamAssignments,
  clearAssignments,
  clearTeamAssignments,
  deleteScoutEntry,
  editOwnFormEntry,
  editPickList,
  saveFormEntry,
  saveScoutEntry,
  importScoutEntries,
  setActiveEvents,
  setArchivedEvents,
  setManualEventTeams,
  setFormSubmissionSettings,
  setAllowMemberRoleChoice,
  setAccountName,
  setAdminsSeeAllProfiles,
  saveAccountTeams,
  setActiveForm,
  setEventAttendance,
  updateFormEntry,
  updateMemberAccess,
  updateScoutEntry,
  updateUserFields,
  updateUserProfile,
} from "@/data/ftc/write";

/** A game is a season, named like the stored data names it: the game id lower-cased. */
const seasonIdOf = (gameId: string): string => gameId.toLowerCase();

export const FTC_SEASONS: readonly ProgramSeason[] = FTC_GAME_ID_LIST.map((id) => {
  const def = FTC_GAME_DEFINITIONS[id];
  return { id: seasonIdOf(id), name: def.label, apiSeason: def.year, formId: def.formId, enabled: def.submittable };
});

export const ftcProgramData: ProgramData = {
  profile: { subscribe: subscribeUserProfile, update: updateUserProfile, updateFields: updateUserFields },
  team: { subscribe: subscribeTeamDoc, setActiveEvents, setArchivedEvents, setManualEventTeams, setFormSubmissionSettings, setAllowMemberRoleChoice, setAccountName, setAdminsSeeAllProfiles, saveAccountTeams, lookupTeamName, setActiveForm },
  scoutEntries: { subscribeTeam: subscribeTeamScoutEntries, getOne: getScoutEntry, snapshotRows: ftcDocsToScoutEntries, save: saveScoutEntry, update: updateScoutEntry, delete: deleteScoutEntry, getForEvent: getScoutEntriesForEvent, importBatch: importScoutEntries },
  formEntries: {
    subscribe: (teamId, query, onData, onError) => subscribeFormEntries(teamId, query, onData, onError),
    save: saveFormEntry,
    update: updateFormEntry,
    editOwn: editOwnFormEntry,
    adminUpdate: adminUpdateFormEntry,
    delete: deleteFormEntry,
  },
  assignments: { subscribe: subscribeAssignments, getTeam: getTeamMatchAssignments, publish: publishAssignments, undo: undoAssignments, clear: clearAssignments, swapSlot: swapAssignmentSlot },
  teamAssignments: { subscribeTeam: subscribeTeamAssignments, publish: publishTeamAssignments, undo: undoTeamAssignments, clear: clearTeamAssignments },
  pickList: { subscribe: subscribePickList, edit: editPickList },
  members: { subscribe: subscribeTeamMembers, updateAccess: updateMemberAccess },
  joinRequests: { subscribePending: subscribePendingJoinRequests, approve: approveJoinRequest, deny: denyJoinRequest },
  attendance: { subscribeTeam: subscribeTeamAttendance, set: setEventAttendance },
  backup: { read: readFtcBackup },
  forms: { subscribeDocs: subscribeFormDocs, loadVersion: getFormVersion, normalizeDoc: ftcDocToFormDoc, normalizeVersion: ftcDocToFormVersion },
  library: {
    subscribeEvents: subscribeLibraryEvents,
    subscribeMatches: subscribeLibraryMatches,
    snapshotRows: ftcDocsToLibraryMatches,
    fetchSharedMatches: fetchSharedLibraryMatches,
    createEvent: createManualEvent,
    deleteEvent: deleteManualEvent,
    updateEvent: updateManualEvent,
    upsertMatches: (actor, event, matches, options) => upsertManualMatches(actor, event, matches.map((m) => scheduleInputFromValid(m, { keepScores: options.keepScores })), options),
    setVideoLink: async (actor, matches, videoId) => void (await setMatchesVideoLink(actor, matches, videoId)),
    setMatchVideo: async (actor, id, video) => void (await setMatchVideo(actor, id, video)),
    setPublished: setMatchesPublished,
    setScores: setMatchScores,
    deleteMatches: deleteManualMatches,
    addHandScoredMatch: (actor, eventCode, match) => addHandScoredMatch(actor, eventCode, scheduleInputFromValid(match)),
    importEvent: async (actor, { eventCode, seasonId }) => {
      const season = FTC_SEASONS.find((s) => s.id === seasonId);
      if (!season) return { ok: false, message: "Pick a season first." };
      // The fetch runs in the server actions (keys read through lib/server/env.ts there); only the schedule comes back.
      const schedule = await fetchFtcSchedule(
        { getEvent: (code, apiSeason) => getEvent(code, apiSeason, "ftc"), getMatches: (code, type, apiSeason) => getMatchesForEvent(code, type, apiSeason, "ftc") },
        { eventCode, apiSeason: season.apiSeason }
      );
      if (!schedule.ok) return { ok: false, message: schedule.message };
      try {
        const r = await importSchedule(actor, { event: { eventCode: schedule.eventCode, eventName: schedule.eventName, seasonId }, matches: schedule.matches });
        return {
          ok: true,
          summary: {
            eventCode: r.eventCode,
            eventName: r.eventName,
            written: r.created + r.updated,
            skipped: r.skippedNoTeams,
            skippedReason: "not scheduled with teams yet (import again later)",
            skippedManual: r.skippedManual,
            detail: `${r.created} new, ${r.updated} updated.` + (r.scored ? ` ${r.scored} with official scores.` : ""),
          },
        };
      } catch (err) {
        return { ok: false, message: err instanceof Error && err.message ? err.message : "Couldn't save the imported schedule. Run the import again: it picks up where it stopped." };
      }
    },
  },
  practice: {
    subscribeTeamSessions,
    subscribeOwnPaused: subscribeOwnPausedSession,
    subscribeSession,
    getSession,
    claimSession,
    updateSession,
    deleteSession,
    hasCompletedAttempt,
    entriesForSession: getScoutEntriesForSession,
    subscribeTeamLiveSessions,
    snapshotRows: ftcDocsToPracticeSessions,
  },
  live: { upsertPresence, removePresence, subscribeMatchScouts, subscribeTeamScouts: subscribeTeamLiveScouts },
  lobby: {
    claimLobby,
    updateLobby,
    heartbeatHost,
    subscribeLobby,
    joinLobby,
    heartbeatPlayer,
    markPlayerSubmitted,
    resetPlayerSubmitted,
    leaveLobbyPlayer,
    subscribePlayers,
    subscribeLobbySessions,
    subscribeMyLobby,
  },
  games: { seasons: FTC_SEASONS, defaultSeasonId: seasonIdOf(CURRENT_FTC_GAME_ID), builtinForms: FTC_BUILTIN_FORMS, plugins: listFtcGamePlugins() },
};
