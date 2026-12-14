"use client";

import { useEffect, useState } from "react";
import { deleteField, doc, onSnapshot, setDoc, updateDoc } from "@/lib/firebase/metered";
import { db, isFirebaseConfigured } from "@/lib/firebase/client";
import type { EventInfo } from "@/lib/events/types";
import type { AccountTeam } from "@/lib/team-number";
import { DEFAULT_PROGRAM, type ProgramId } from "@/config/programs/types";
import { programData, useProgramData } from "@/lib/program/data";
import type { ActiveEventsState } from "@/lib/active-events";
import type { CsSubmissionControls, CsTeamDoc, SubmissionLockout } from "@/data/cs/types";
import { readArchivedEvents } from "@/lib/events/archive";
import type { FormSubmissionSettings } from "@/lib/forms/submission-settings";
import { csTeamToTeamDoc, selectedEventNamesPatch, selectedEventsPatch } from "@/data/cs/teams";

export type TeamDoc = {
  /** The team's number, from CS's `teamNumber` string (0 when it has none). Prefer useOurTeam() (lib/our-team.ts). */
  number: number;
  /** The team's name, from CS's `teamName`. */
  name: string | null;
  /** P21: which form each season uses (`{ [seasonId]: formId }`), set by an admin. Absent = every season uses its own default (the built-in). See lib/forms/resolve.ts `activeFormIdFor`. */
  activeForms?: Record<string, string>;
  /** P20: the TEAM owner's uid: authoritative for ownership. Server-written only (rules refuse it from any client). See lib/team-owner.ts. */
  ownerUid?: string;
  /** P20: a pending ownership transfer (see `readPendingTransfer`/`livePendingTransfer` in lib/team-owner.ts). Server-written only; expires after 7 days. */
  pendingTransfer?: unknown;
  /** Optional display name for the account itself (e.g. the robotics organisation), separate from the team's own name. Additive, not written by this app. */
  accountName?: string | null;
  /** T-289: may the team's admins open every teammate's profile, private ones too? Absent means yes (the default); only `false` turns it off. The profile rules read it. */
  adminsSeeAllProfiles?: boolean;
  joinCode: string;
  activeEventCode: string | null;
  activeSeasonId: number | null;
  // Denormalized copy of the active event's own details, so every page
  // reading "what's the active event" doesn't need a second FIRST API round
  // trip just to show its name/dates — refreshed whenever an admin sets a
  // new one (see setActiveEvent below).
  activeEvent: EventInfo | null;
  /**
   * FIX1: the team can have several active events at once. `activeEventCode`/
   * `activeSeasonId`/`activeEvent` above stay as the **primary** event so
   * pre-FIX1 readers keep working; these two hold the full selection (always
   * including the primary). Optional — absent on teams created before FIX1,
   * which `readActiveEvents()` (lib/active-events.ts) reads as a one-event list.
   */
  activeEventCodes?: string[];
  /** Denormalized copies of every active event, same reason as `activeEvent`. */
  activeEvents?: EventInfo[];
  /** The teams this account scouts for, in the account's order, for a program that allows several (see lib/our-team.ts). Absent: the one team in `number` / `name`. */
  accountTeams?: AccountTeam[];
  /** D1: CS's `selectedEvents` (TBA keys): the SINGLE source of truth for the active events. `activeEvents` and friends above are derived from it on read. */
  selectedEvents?: string[];
  /** ADDITIVE (rebuild only): `{ [eventKey]: name }` for the selected events, written with `selectedEvents` (see data/cs/teams.ts). The "stored" step of the event-name chain (lib/events/names.ts). */
  selectedEventNames?: Record<string, string>;
  /** ADDITIVE (Session D): event codes an admin archived (both programs). They stay selected; only the event pickers skip them. Absent: none. */
  archivedEvents?: string[];
  /** ADDITIVE (Session E, both programs): the team's form-submission switches (master and per season). Absent: everything is open. See lib/forms/submission-settings.ts. */
  formSubmissionSettings?: FormSubmissionSettings;
  /** ADDITIVE (memberships build 2, both programs): may people who ask to join pick a role? Default OFF (absent = off). The server decides again at approval and never grants an admin role. */
  allowMemberRoleChoice?: boolean;
  /** D1: CS `submissionControls` as stored. Use `submissionLockout` to gate a new submission. */
  submissionControls?: CsSubmissionControls;
  /** D1: the lockout CS's `assertSubmissionsOpen` enforces on every NEW submission (edit mode bypasses it). */
  submissionLockout?: SubmissionLockout;
  /** D1: CS `eventAttendees` ({ eventKey: (uid | name)[] }), passed through untouched. */
  eventAttendees?: Record<string, string[]>;
  /** D1: CS `manualTeamListsByEvent`, passed through untouched. */
  manualTeamListsByEvent?: Record<string, unknown>;
  /** D1: CS `formAccessOverrides` ({ formKey: uid[] }), passed through untouched. */
  formAccessOverrides?: Record<string, string[]>;
  /** D1: CS `timeOverride`, passed through untouched. */
  timeOverride?: NonNullable<CsTeamDoc["timeOverride"]>;
  /** P3: admin-set in Match Library. Optional — absent on teams created before this field existed, treat as `false`. */
  usePlaceholderVideo?: boolean;
  /** P14: set (in the same transaction that creates them) once the starter changelog drafts have been seeded, so they're never recreated after an admin deletes them. */
  changelogSeeded?: boolean;
  /** P15: set once this team's admin has stamped the pre-P15 library docs with `origin`/`published` (lib/library/store.ts backfillLibraryMetadata), so it isn't re-run on every login. */
  libraryBackfilled?: boolean;
};

/**
 * Realtime subscription to the *caller's own* team doc — `teamId` comes
 * from their profile (`useAuth().profile?.teamId`), not a fixed id (team docs get an auto-generated id, created
 * via /api/team/create, since more than one can exist). Pass `null` while
 * the caller's profile hasn't loaded yet, or isn't on a team at all.
 */
export function useTeamDoc(teamId: string | null) {
  // A namespaced program reads its own team doc through its data port; the root program's read below is untouched.
  const data = useProgramData();
  const [team, setTeam] = useState<TeamDoc | null>(null);
  // isFirebaseConfigured() is a pure, static check — folding it into the
  // initializer (rather than setting it from inside the effect below) means
  // the "not configured" case never needs a synchronous setState in an effect.
  const [loaded, setLoaded] = useState(() => !isFirebaseConfigured());

  useEffect(() => {
    if (!teamId || !isFirebaseConfigured()) {
      // Deliberate: resets to "no team" whenever teamId becomes unavailable
      // (profile not loaded yet, or this user isn't on a team), rather than
      // leaving a previous team's data on screen.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTeam(null);
      setLoaded(true);
      return;
    }
    if (data) {
      return data.team.subscribe(
        teamId,
        (next) => {
          setTeam(next);
          setLoaded(true);
        },
        () => {
          // already reported by the port (reportFirestoreError)
          setTeam(null);
          setLoaded(true);
        }
      );
    }
    const unsubscribe = onSnapshot(
      doc(db, "teams", teamId),
      (snap) => {
        setTeam(snap.exists() ? csTeamToTeamDoc(snap.id, snap.data() as CsTeamDoc) : null);
        setLoaded(true);
      },
      (err) => {
        console.error("teams/{teamId} subscription failed:", err);
        setTeam(null);
        setLoaded(true);
      }
    );
    return unsubscribe;
  }, [teamId, data]);

  return { team, loaded };
}

/**
 * FIX1 / D1: writes the multi-event selection to CS's `selectedEvents` (TBA keys, primary first, de-duplicated, max 10) with a merge
 * write, and to nothing else: `selectedEvents` is the single source of truth, every other team field is left untouched. Admin-gated at
 * the call site (Event Selection page) via usePermissions(); also enforced in firestore.rules.
 */
export async function setActiveEvents(teamId: string, state: ActiveEventsState, program: ProgramId = DEFAULT_PROGRAM) {
  // A namespaced program stores its active events in its own shape (complete event records) and writes them through its data port.
  const data = programData(program);
  if (data) return data.team.setActiveEvents(teamId, state);
  // `selectedEventNames` is the additive names map (merged key by key, nothing else touched); absent when no event has a real name yet.
  await setDoc(doc(db, "teams", teamId), { ...selectedEventsPatch(state), ...selectedEventNamesPatch(state) }, { merge: true });
}

/**
 * Session D: writes the team's archived event codes, ADDITIVE field `archivedEvents`, with a merge write beside `selectedEvents` (which is
 * not touched). Admin-gated at the call site and by the rules. A namespaced program writes it through its data port (its own path).
 */
export async function setArchivedEvents(teamId: string, codes: string[], program: ProgramId = DEFAULT_PROGRAM) {
  const data = programData(program);
  if (data) return data.team.setArchivedEvents(teamId, readArchivedEvents(codes));
  await setDoc(doc(db, "teams", teamId), { archivedEvents: readArchivedEvents(codes) }, { merge: true });
}

/**
 * T-041: writes the numbers an admin entered for ONE event into `manualTeamListsByEvent[eventCode]` (the field the old CS app used; additive for
 * the other program), a merge write that leaves the other events' lists and every other team field alone. An empty list clears the event's entry. Admin-gated
 * at the call site and by the rules. A namespaced program writes it through its data port (its own path).
 */
export async function setManualEventTeams(teamId: string, eventCode: string, numbers: readonly number[], program: ProgramId = DEFAULT_PROGRAM) {
  const data = programData(program);
  if (data) return data.team.setManualEventTeams(teamId, eventCode, [...numbers]);
  await setDoc(doc(db, "teams", teamId), { manualTeamListsByEvent: { [eventCode]: [...numbers] } }, { merge: true });
}

/**
 * Session E: writes the team's form-submission switches, ADDITIVE field `formSubmissionSettings`, with a merge write (nothing else on the team doc is
 * touched). Team admins and owners only, by the rules and at the call site. A namespaced program writes it through its data port (its own path).
 */
export async function setFormSubmissionSettings(teamId: string, settings: FormSubmissionSettings, program: ProgramId = DEFAULT_PROGRAM) {
  const data = programData(program);
  if (data) return data.team.setFormSubmissionSettings(teamId, settings);
  await setDoc(doc(db, "teams", teamId), { formSubmissionSettings: settings }, { merge: true });
}

/**
 * Memberships build 2: the team's "Let joiners choose their role" switch (ADDITIVE field `allowMemberRoleChoice`, merge write, nothing else on the team doc is touched).
 * Team admins and owners only, by the rules and at the call site. A namespaced program writes its own team path through its data port.
 */
export async function setAllowMemberRoleChoice(teamId: string, value: boolean, program: ProgramId = DEFAULT_PROGRAM) {
  const data = programData(program);
  if (data) return data.team.setAllowMemberRoleChoice(teamId, value);
  await setDoc(doc(db, "teams", teamId), { allowMemberRoleChoice: value }, { merge: true });
}

/**
 * Team Settings: the team's optional organization name (`accountName`, at most 60 characters, the bound the rules in both programs check; empty removes it). It is the name shown for the team in the
 * team switcher and My teams. Merge write of that one field. Team admins and owners only, by the rules and at the call site.
 */
export async function setAccountName(teamId: string, value: string, program: ProgramId = DEFAULT_PROGRAM) {
  const data = programData(program);
  if (data) return data.team.setAccountName(teamId, value);
  const name = value.trim().slice(0, 60);
  await setDoc(doc(db, "teams", teamId), { accountName: name === "" ? deleteField() : name }, { merge: true });
}

/** T-289: the team's "Admins can see every profile" switch (admins and the owner, by the rules). Writes that field and nothing else. */
export async function setTeamAdminsSeeAllProfiles(teamId: string, value: boolean, program: ProgramId = DEFAULT_PROGRAM) {
  const data = programData(program);
  if (data) return data.team.setAdminsSeeAllProfiles(teamId, value);
  await setDoc(doc(db, "teams", teamId), { adminsSeeAllProfiles: value }, { merge: true });
}

/** Single-event convenience over setActiveEvents() — replaces the whole selection with this one event (or clears it). */
export async function setActiveEvent(teamId: string, event: EventInfo | null, program: ProgramId = DEFAULT_PROGRAM) {
  await setActiveEvents(teamId, event ? { events: [event], primaryCode: event.code } : { events: [], primaryCode: null }, program);
}

/** Admin-gated at the call site (Admin Panel > Match Library) via usePermissions(); also enforced in firestore.rules. */
export async function setUsePlaceholderVideo(teamId: string, value: boolean) {
  await updateDoc(doc(db, "teams", teamId), { usePlaceholderVideo: value });
}
