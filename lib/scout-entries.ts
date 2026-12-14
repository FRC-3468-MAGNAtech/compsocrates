"use client";

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  where,
  type Query,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from "@/lib/firebase/metered";
import { useEffect, useMemo, useState } from "react";
import { expandEventKeyAliases, normalizeEventKey } from "@/config/event";
import { csDocsToScoutEntries, csDocToScoutEntry, entryFlagStatePatch, flagStateDocId, indexFlagStates, scoutEntryToCsDoc, scoutEntryToCsPatch } from "@/data/cs/scouting";
import type { CsFlagState, CsRecord } from "@/data/cs/types";
import { str, stripUndefined } from "@/data/cs/util";
import { auth, db, isFirebaseConfigured } from "@/lib/firebase/client";
import { DEFAULT_PROGRAM, type ProgramId } from "@/config/programs/types";
import { programData, useProgramData } from "@/lib/program/data";
import { loadRosterExtras } from "@/lib/team-roster";
import { isQuotaExceeded } from "@/lib/quota";
import { currentFlagStates, refreshFlagStateDoc, subscribeFlagStates } from "@/lib/flag-states";
import { clearLegacyCache, legacyCacheKey, readLegacy, writeLegacy } from "@/lib/legacy-cache";
import type { FirestoreFailure } from "@/lib/firestore-errors";
import { readFailureReporter } from "@/lib/read-failures";
import { assertSubmissionOpen, type SubmissionGateInput } from "@/lib/forms/submission-guard";
import type { MatchType } from "@/lib/events/types";
import type { Form, FormValues, StickyNote } from "@/lib/forms/types";
import { storableScore, type ScoreResult } from "@/lib/forms/scoring";
import { commentsFrom, joinNotes } from "@/lib/forms/values";
import type { GameId } from "@/lib/games/types";
import { personalScopeUid } from "@/lib/personal/scope";
import { withoutTestEntries } from "@/lib/events/app-testing";
import { personalEntriesForSession, savePersonalEntry } from "@/lib/personal/practice-store";
import { useProgram } from "@/lib/program/context";
import { SnapshotMismatch, isQuotaFailure, loadSnapshot, onSnapshotRefreshed, useSnapshotDecision, type SnapshotLoad } from "@/lib/snapshot/client";
import type { SnapshotDoc } from "@/lib/snapshot/model";
import { noteEntryWrite, pendingEntryTouches, subscribeEntryWrites } from "@/lib/snapshot/entry-overlay";
import { applyWriteOverlay, touchKey } from "@/lib/snapshot/write-overlay";
import { testStamp } from "@/lib/test-account";

/** The three standard phase subtotals and the total; `byPhase` is only present when some other (custom) phase also scored (P21), so ordinary entries are unchanged. */
export type ScoreBreakdown = { auto: number; teleop: number; endgame: number; total: number; byPhase?: Record<string, number> };

export type AccuracyStatus = "complete" | "needs-robots" | "awaiting-results" | "not-applicable";

export type AccuracyResult = {
  status: AccuracyStatus;
  value: number | null;
  scoutedTotal: number | null;
  penaltyPoints: number | null;
  officialScore: number | null;
};

export const notApplicableAccuracy: AccuracyResult = {
  status: "not-applicable",
  value: null,
  scoutedTotal: null,
  penaltyPoints: null,
  officialScore: null,
};

export type ManualFlagReason =
  | "No teleop score"
  | "No auto score"
  | "Unrealistic scoring"
  | "Wrong team scouted"
  | "Scout started late"
  | "Scout left early"
  | "Duplicate entry"
  | "Other";

/** `detail` (T-099, derived flags only): the entry-specific line the Config dialog shows under the rule's explanation. */
export type AutoFlag = { ruleId: string; dismissed: boolean; detail?: string };
export type ManualFlag = { id: string; reason: ManualFlagReason; note?: string; addedAt: string };

/** P3: 'event' (today's Match Scout Form), 'practice' (a solo/lobby session against a library match), 'live' (scouting a real event in real time as a practice session). */
export type ScoutEntrySource = "event" | "practice" | "live";
/** Only meaningful for `source: "practice"` — null for 'event'/'live'. See lib/practice-sessions.ts's getCategory(). */
export type ScoutEntryMode = "trial" | "competitive" | null;

export type ScoutEntry = {
  id: string;
  teamId: string;
  uid: string;
  source: ScoutEntrySource;
  mode: ScoutEntryMode;
  /** P21: the form (and the immutable version of it) this entry was scouted with, so it can always be read, displayed and rescored against that form. */
  formId: string;
  formVersion: number;
  scoutName: string;
  eventCode: string;
  matchType: MatchType;
  matchNumber: number;
  teamNumber: number;
  /**
   * P21: the entry's values keyed by the form's field `key`: what every reader should use, through `entryValues()` (lib/forms/entry-values.ts), which
   * applies the form's key aliases.
   */
  values?: FormValues;
  score: ScoreBreakdown;
  /** P21: present (as `false`) only on entries from a form with scoring off: they have no score, so accuracy and everything that depends on it is "n/a" for them. */
  scored?: false;
  comments: string;
  /** P27: the sticky notes written while filling the form (the panel itself is P28). `comments` is derived from them too, for the old Comments column. */
  stickyNotes?: StickyNote[];
  /** P27: the alliance a form about an alliance (Lead Scout, Match Strategy, Drive Reflection) was filled for; absent on match-scout entries. */
  alliance?: "red" | "blue" | null;
  /** P27: for a plan-versus-actual form: the entry it was prefilled from, and how many answers differed from it when it was submitted. */
  linkedEntryId?: string | null;
  planDifferences?: number;
  /** Client-set ISO timestamp, usable immediately (including offline, before createdAt syncs). */
  submittedAt: string;
  excluded: boolean;
  /** T-288: saved by a Test Account: left out of every real analytics view, stat, leaderboard and achievement. Absent on real data. */
  isTest?: boolean;
  autoFlags: AutoFlag[];
  manualFlags: ManualFlag[];
  accuracy: AccuracyResult | null;
  /** P3: set for 'practice'/'live' entries — the practiceSessions doc this entry belongs to. */
  sessionId: string | null;
  /** P3: set for 'practice' entries scored against an imported libraryMatches doc. */
  libraryMatchId: string | null;
  /** ADDITIVE (a program with its own store): "csv" marks an entry an admin imported from a file, so it can be told apart from a scout's own and removed. Absent on every other entry. */
  importedFrom?: "csv";
  /** D1 (additive): the game the entry was scouted for ("REBUILT" | "REEFSCAPE" | "CHARGED_UP"), from the CS doc's `game`. */
  game?: GameId;
  /** D1 (additive): CS keeps "exclude from accuracy" on `scoutingFlagStates` (separate from `excluded`, CS's `excludeFromStats`). */
  excludeFromAccuracy?: boolean;
  /** D1/D10 (additive): the CS-side strings this entry was read from, kept so rewriting an unchanged entry never alters them. See data/cs/scouting.ts. */
  legacy?: ScoutEntryLegacy;
};

/** The original CS strings of an entry read through `data/cs/scouting.ts` (`matchId` `qf2`, `matchType` `finals`, `matchNumber` "2", `teamNumber` "254", `eventKey` as stored). */
export type ScoutEntryLegacy = {
  /** Which kind of `scouting` row this was (always "official" or "practice" for an entry). */
  kind: "official" | "practice";
  matchId?: string;
  matchType?: string;
  matchNumber?: string;
  teamNumber?: string;
  eventKey?: string;
};

/**
 * P21: everything about an entry that comes from its form: which form and version, the keyed values, the score as it is stored, and the summary
 * comment. Build it with `entryPayloadFor` so every writer stores the same shape.
 */
export type EntryPayload = {
  formId: string;
  formVersion: number;
  values: FormValues;
  score: ScoreBreakdown;
  scored?: false;
  comments: string;
  stickyNotes?: StickyNote[];
};

/**
 * The summary comment: the form's `comments` field text (if it has one) and the sticky notes' text, joined with " | " (P27). With no notes it is exactly what it
 * always was, so the Comments column and every old entry read the same.
 */
export function derivedComments(form: Pick<Form, "sections">, values: FormValues, stickyNotes?: readonly StickyNote[]): string {
  const base = commentsFrom(form, values);
  const notes = joinNotes(stickyNotes);
  return [base, notes].filter((x) => x.trim() !== "").join(" | ");
}

export function entryPayloadFor(form: Pick<Form, "id" | "version" | "sections" | "scoringEnabled">, values: FormValues, score: ScoreResult, extras: { stickyNotes?: StickyNote[] } = {}): EntryPayload {
  return {
    formId: form.id,
    formVersion: form.version,
    values,
    score: storableScore(score),
    ...(form.scoringEnabled ? {} : { scored: false as const }),
    comments: derivedComments(form, values, extras.stickyNotes),
    ...(extras.stickyNotes && extras.stickyNotes.length > 0 ? { stickyNotes: extras.stickyNotes } : {}),
  };
}

/** Does this entry have a score at all? (False for entries from a form with scoring off: their accuracy is "n/a".) */
export const isScored = (entry: Pick<ScoutEntry, "scored">): boolean => entry.scored !== false;

export type SaveEntryInput = Pick<ScoutEntry, "scoutName" | "eventCode" | "matchType" | "matchNumber" | "teamNumber"> &
  EntryPayload &
  Partial<Pick<ScoutEntry, "source" | "mode" | "sessionId" | "libraryMatchId" | "importedFrom">> & {
    /** T-288: set by `saveEntry` for a Test Account (`lib/test-account.ts`); callers leave it out. */
    isTest?: boolean;
    /** Session E: which season this entry is for, so the team's submission switches apply to it. Checked by `saveEntry`, never written to the document. */
    gate?: SubmissionGateInput;
  };

/**
 * D1: entries are stored in CS's `scouting` collection (and their manual flags in `scoutingFlagStates`), through the pure
 * converters in data/cs/scouting.ts. Everything below keeps the exported names the app's pages call.
 *
 *  - READ  `scouting where teamId == team`, plus one `scoutingFlagStates where teamId == team` listener shared per team. Rows that
 *          are not entries (sub-in, lead, unknown game) are dropped client-side (`classifyCsRow`). Older rows without a `teamId`
 *          are reached through a one-shot fallback by the team members' `scoutId` / `scoutName` (team-wide reads only).
 *  - WRITE `addDoc` in the CS shape; edits are `setDoc(..., { merge: true })` of only the changed top-level fields, so fields
 *          this app does not know survive (D10). Flag / dismissal / exclude-from-accuracy changes go to `scoutingFlagStates`.
 *  - DELETE removes the scouting doc (and, best effort, its flag state).
 */
const COLLECTION = "scouting";
const FLAG_COLLECTION = "scoutingFlagStates";

/** Firestore's `in` operator takes at most 30 values. */
const IN_LIMIT = 30;

type RawRow = { id: string; data: CsRecord; pending: boolean };

// Flag states: ONE listener per team, shared by every entry subscription AND by the practice extras: lib/flag-states.ts.

async function loadFlagStates(teamId: string): Promise<ReadonlyMap<string, CsFlagState>> {
  try {
    const snap = await getDocs(query(collection(db, FLAG_COLLECTION), where("teamId", "==", teamId)));
    return indexFlagStates(snap.docs.map((d) => d.data() as CsFlagState));
  } catch (err) {
    console.warn("scoutingFlagStates read failed, continuing without flag states:", err);
    return new Map();
  }
}

const toRaw = (d: QueryDocumentSnapshot): RawRow => ({ id: d.id, data: d.data() as CsRecord, pending: d.metadata.hasPendingWrites });

function toEntries(rows: readonly RawRow[], teamId: string, flags: ReadonlyMap<string, CsFlagState>): ScoutEntry[] {
  return csDocsToScoutEntries(rows, flags, { fallbackTeamId: teamId });
}

/** Subscribes to one scouting query (already scoped to the team) and keeps its entries merged with the team's flag states. */
function subscribeEntryQuery(teamId: string, q: Query, callback: (entries: ScoutEntry[], pendingWrites: number) => void, label: string): Unsubscribe {
  let rows: RawRow[] = [];
  const emit = () => callback(toEntries(rows, teamId, currentFlagStates(teamId)), rows.filter((r) => r.pending).length);
  // A failed read is shown in the shell's banner (T-176) instead of only the console.
  const reporter = readFailureReporter("Couldn't load scouting entries", `${COLLECTION} where teamId == ours (${label})`);
  const unsubscribeRows = onSnapshot(
    q,
    { includeMetadataChanges: true },
    (snap) => {
      reporter.ok();
      rows = snap.docs.map(toRaw);
      emit();
    },
    (err) => reporter.fail(err)
  );
  const unsubscribeFlags = subscribeFlagStates(teamId, emit);
  return () => {
    unsubscribeRows();
    unsubscribeFlags();
  };
}

const teamQuery = (teamId: string, ...extra: QueryConstraint[]) => query(collection(db, COLLECTION), where("teamId", "==", teamId), ...extra);

/** `eventKey in [canonical key + every alias spelling]`: stored data may use either (config/event.ts). */
const eventConstraint = (eventCode: string) => where("eventKey", "in", expandEventKeyAliases(eventCode).slice(0, IN_LIMIT));

// ---------------------------------------------------------------------------------------------------------------------
// Legacy rows without a teamId (CS `getTeamEntries` joined them through the scouts' names)
// ---------------------------------------------------------------------------------------------------------------------

const fallbackCache = new Map<string, Promise<RawRow[]>>();

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Rows written before CS stamped `teamId` (or by users with no team at the time) are invisible to `where teamId ==`. They are
 * found through the team's members: `scoutId in [uids]` and `scoutName in [names]`, 30 per query, keeping only rows whose
 * `teamId` is empty or missing (a row stamped with another team belongs to that team). One-shot per team per session, since
 * such rows are historical and every new write carries a `teamId`.
 */
function loadLegacyRows(teamId: string): Promise<RawRow[]> {
  const cached = fallbackCache.get(teamId);
  if (cached) return cached;
  // The kept rows are remembered on this device for 6 hours (lib/legacy-cache.ts), so the two `in` queries below run once per 6 hours instead of on every page load.
  const uid = auth.currentUser?.uid ?? null;
  const persistKey = uid ? legacyCacheKey({ uid, program: DEFAULT_PROGRAM, teamId }) : null;
  const remembered = persistKey ? readLegacy<RawRow[]>("entries", persistKey) : null;
  if (remembered) {
    const hit = Promise.resolve(remembered);
    fallbackCache.set(teamId, hit);
    return hit;
  }
  const task = (async () => {
    const members = await getDocs(query(collection(db, "users"), where("teamId", "==", teamId)));
    // The roster seam: members whose active team is another one still have legacy rows here. Nothing extra is read while the memberships switch is OFF.
    const extras = (await loadRosterExtras(DEFAULT_PROGRAM, teamId)).members.filter((m) => !members.docs.some((d) => d.id === m.uid));
    const uids = [...members.docs.map((d) => d.id), ...extras.map((m) => m.uid)];
    const names = [...new Set([...members.docs.map((d) => str(d.data().displayName).trim()), ...extras.map((m) => m.name)].filter(Boolean))];
    const snaps = await Promise.all([
      ...chunk(uids, IN_LIMIT).map((ids) => getDocs(query(collection(db, COLLECTION), where("scoutId", "in", ids)))),
      ...chunk(names, IN_LIMIT).map((list) => getDocs(query(collection(db, COLLECTION), where("scoutName", "in", list)))),
    ]);
    const byId = new Map<string, RawRow>();
    for (const snap of snaps) {
      for (const d of snap.docs) {
        if (str(d.data().teamId).trim() === "" && !byId.has(d.id)) byId.set(d.id, toRaw(d));
      }
    }
    const kept = [...byId.values()];
    if (persistKey) writeLegacy("entries", persistKey, kept.map((r) => ({ id: r.id, data: r.data, pending: false })));
    return kept;
  })().catch((err) => {
    console.warn("legacy scouting rows fallback failed:", err);
    fallbackCache.delete(teamId);
    return [] as RawRow[];
  });
  fallbackCache.set(teamId, task);
  return task;
}

/** Test hook: forget this page load's in-memory copy, as a reload does (the device copy is cleared by `clearLegacyCache`). */
export function resetLegacyRowsMemoryForTests(): void {
  fallbackCache.clear();
}

function mergeRows(primary: readonly RawRow[], extra: readonly RawRow[]): RawRow[] {
  const seen = new Set(primary.map((r) => r.id));
  return [...primary, ...extra.filter((r) => !seen.has(r.id))];
}

// ---------------------------------------------------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------------------------------------------------

/**
 * The CS `scouting` document `saveEntry` writes for a new entry: pure (no Firestore), so each game's submission can be checked against the raw shape
 * CS reads. Throws for a form CS cannot store (a game that is not submittable, or a form no game plugin owns): nothing should be written then.
 */
export function entryDocForSave(teamId: string, uid: string, input: SaveEntryInput, options: { now?: number } = {}): CsRecord {
  const { source = "event", mode = null, sessionId = null, libraryMatchId = null } = input;
  const draft: ScoutEntry = {
    id: "",
    teamId,
    uid,
    source,
    mode,
    formId: input.formId,
    formVersion: input.formVersion,
    scoutName: input.scoutName,
    eventCode: normalizeEventKey(input.eventCode),
    matchType: input.matchType,
    matchNumber: input.matchNumber,
    teamNumber: input.teamNumber,
    values: input.values,
    score: input.score,
    comments: input.comments,
    ...(input.stickyNotes && input.stickyNotes.length > 0 ? { stickyNotes: input.stickyNotes } : {}),
    alliance: null,
    submittedAt: new Date(options.now ?? Date.now()).toISOString(),
    excluded: false,
    autoFlags: [],
    manualFlags: [],
    accuracy: null,
    sessionId,
    libraryMatchId,
  };
  return stripUndefined(scoutEntryToCsDoc(draft, undefined, { actorUid: uid, now: options.now }));
}

/** `program` picks where the entry is written: the default program's `scouting` collection (below), or a namespaced program's own through its data port. */
export async function saveEntry(teamId: string, uid: string, input: SaveEntryInput, program: ProgramId = DEFAULT_PROGRAM): Promise<void> {
  // An account with no team only ever saves practice, into its own private path (no team id, no team collection).
  const personalUid = personalScopeUid();
  if (personalUid) {
    if (input.source !== "practice") throw new Error("Only practice can be saved without a team.");
    return savePersonalEntry(program, personalUid, input);
  }
  // Session E: the team's submission switches, enforced here for every new entry (the one place; edits go through updateEntry and are never gated).
  // Practice Scouting (a practice or live-practice session) is never closed, in either program: it is harmless and always encouraged.
  if (input.source !== "practice" && input.source !== "live") assertSubmissionOpen(program, teamId, input.gate);
  // T-288: a Test Account's entry is test data.
  input = { ...input, ...testStamp(program) };
  const data = programData(program);
  if (data) {
    const id = await data.scoutEntries.save(teamId, uid, input);
    if (id) noteEntryWrite(program, id); // a list served from the entries snapshot shows it at once (T-240 (b))
    return;
  }
  // Throws for a form CS cannot store: nothing is written.
  const ref = await addDoc(collection(db, COLLECTION), { ...entryDocForSave(teamId, uid, input), ...(input.isTest ? { isTest: true } : {}) });
  noteEntryWrite(program, ref.id);
}

// ---------------------------------------------------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------------------------------------------------

/** Every entry of the team (all sources), plus legacy rows without a `teamId`. */
/** Every entry of the team once (a program with its own entry store reads it through its port; a failed read rejects, it is never an empty list). */
function readTeamEntriesOnce(port: NonNullable<ReturnType<typeof programData>>, teamId: string): Promise<ScoutEntry[]> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let stop: (() => void) | null = null;
    const finish = (done: () => void) => {
      if (settled) return;
      settled = true;
      stop?.();
      done();
    };
    stop = port.scoutEntries.subscribeTeam(
      teamId,
      (entries) => finish(() => resolve(entries)),
      (failure) => finish(() => reject(new Error(failure.message)))
    );
    if (settled) stop();
  });
}

export async function getEntries(teamId: string, program: ProgramId = DEFAULT_PROGRAM): Promise<ScoutEntry[]> {
  const port = programData(program);
  if (port) return readTeamEntriesOnce(port, teamId);
  const [snap, legacy, flags] = await Promise.all([getDocs(teamQuery(teamId)), loadLegacyRows(teamId), loadFlagStates(teamId)]);
  return toEntries(mergeRows(snap.docs.map(toRaw), legacy), teamId, flags);
}

/**
 * "event"-sourced entries for one real event only (`source === "event"`: practice-session rows can carry the same event key and
 * must not mix into Match Analytics). Matches every spelling of the event key (aliases, config/event.ts).
 */
export async function getEntriesForEvent(teamId: string, eventCode: string, program: ProgramId = DEFAULT_PROGRAM): Promise<ScoutEntry[]> {
  // A namespaced program reads the event's entries through its port (`teamId ==` and `eventCode ==`); the default program's read below is untouched.
  const port = programData(program);
  if (port) return port.scoutEntries.getForEvent(teamId, eventCode);
  const [snap, flags] = await Promise.all([getDocs(teamQuery(teamId, eventConstraint(eventCode))), loadFlagStates(teamId)]);
  return toEntries(snap.docs.map(toRaw), teamId, flags).filter((e) => e.source === "event");
}

/** P9: the documented, canonical name for "an analytics page's real-event data": a plain alias for `getEntriesForEvent`. */
export const getEventEntries = getEntriesForEvent;

/**
 * Realtime subscription for one event's "event"-sourced entries only. `pendingWrites` counts the returned docs that are local
 * writes not yet acknowledged by the server (Firestore tracks this per document), which drives the "N pending sync" indicator.
 */
export function subscribeEntries(teamId: string, eventCode: string, callback: (entries: ScoutEntry[], pendingWrites: number) => void): Unsubscribe {
  return subscribeEntryQuery(
    teamId,
    teamQuery(teamId, eventConstraint(eventCode)),
    (entries, pending) =>
      callback(
        entries.filter((e) => e.source === "event"),
        pending
      ),
    "scouting"
  );
}

/**
 * T-272: how many of the team's entries for one event are saved on this device but not yet on the server (the shell's "N pending sync" chip). A pending write
 * lives in the local cache (IndexedDB, so it survives a reload), so this listens to the CACHE ONLY: Firestore never asks the server and bills no read, and the
 * read meter skips `fromCache` snapshots. Counts the same rows `subscribeEntries` counted (every source, not only event entries); nothing is converted.
 */
export function subscribePendingEntryCount(teamId: string, eventCode: string, callback: (pendingWrites: number) => void): Unsubscribe {
  // A failed read is shown in the shell's banner (T-176), as the event listener it replaces did.
  const reporter = readFailureReporter("Couldn't load scouting entries", `${COLLECTION} where teamId == ours (pending sync, this device)`);
  return onSnapshot(
    teamQuery(teamId, eventConstraint(eventCode)),
    { source: "cache", includeMetadataChanges: true },
    (snap) => {
      reporter.ok();
      callback(snap.docs.filter((d) => d.metadata.hasPendingWrites).length);
    },
    (err) => reporter.fail(err)
  );
}

/** P4: every entry saved so far for one practice session (`practiceSessionId`), so Results can assemble both robots' entries. */
export async function getEntriesForSession(teamId: string, sessionId: string, program: ProgramId = DEFAULT_PROGRAM): Promise<ScoutEntry[]> {
  const personalUid = personalScopeUid();
  if (personalUid) return personalEntriesForSession(program, personalUid, sessionId);
  const port = programData(program)?.practice;
  if (port) return port.entriesForSession(teamId, sessionId);
  const [snap, flags] = await Promise.all([getDocs(teamQuery(teamId, where("practiceSessionId", "==", sessionId))), loadFlagStates(teamId)]);
  return toEntries(snap.docs.map(toRaw), teamId, flags);
}

/** P7: both alliance robots' entries for a match, realtime, found by the match itself rather than by one session. */
export function useEntriesForMatch(teamId: string | null, eventCode: string | null, matchType: ScoutEntry["matchType"] | null, matchNumber: number | null) {
  const [entries, setEntries] = useState<ScoutEntry[]>([]);
  const [loaded, setLoaded] = useState(() => !isFirebaseConfigured());

  useEffect(() => {
    if (!teamId || !eventCode || !matchType || matchNumber === null || !isFirebaseConfigured()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setEntries([]);
      setLoaded(true);
      return;
    }
    // CS has no query by (type, number): its match ids vary (`q12`, `qf2m1`, labels). Query the event, match on the parsed identity.
    return subscribeEntryQuery(
      teamId,
      teamQuery(teamId, eventConstraint(eventCode)),
      (all) => {
        setEntries(all.filter((e) => e.matchType === matchType && e.matchNumber === matchNumber));
        setLoaded(true);
      },
      "entries-for-match"
    );
  }, [teamId, eventCode, matchType, matchNumber]);

  return { entries, loaded };
}

type TeamSnapshot = { entries: ScoutEntry[]; loaded: boolean };
type TeamFeed = { listeners: Set<(s: TeamSnapshot) => void>; snapshot: TeamSnapshot; stop: () => void };
const teamFeeds = new Map<string, TeamFeed>();

/** One shared subscription per team (rows + legacy fallback + flag states) however many components use `useTeamScoutEntries`. */
function subscribeTeamFeed(teamId: string, listener: (s: TeamSnapshot) => void): Unsubscribe {
  let feed = teamFeeds.get(teamId);
  if (!feed) {
    const created: TeamFeed = { listeners: new Set(), snapshot: { entries: [], loaded: false }, stop: () => {} };
    let primary: RawRow[] = [];
    let legacy: RawRow[] = [];
    let primaryLoaded = false;
    const emit = () => {
      created.snapshot = { entries: toEntries(mergeRows(primary, legacy), teamId, currentFlagStates(teamId)), loaded: primaryLoaded };
      created.listeners.forEach((l) => l(created.snapshot));
    };
    let alive = true;
    // A failed read is shown in the shell's banner (T-176), so an empty list is never mistaken for "no entries".
    const reporter = readFailureReporter("Couldn't load the team's scouting entries", `${COLLECTION} where teamId == ours`);
    const unsubscribeRows = onSnapshot(
      teamQuery(teamId),
      (snap) => {
        reporter.ok();
        primary = snap.docs.map(toRaw);
        primaryLoaded = true;
        emit();
      },
      (err) => {
        reporter.fail(err);
        // The daily quota running out must not blank a page that is already showing data: keep the last rows. Any other failure clears them, as before.
        if (!isQuotaExceeded(err)) primary = [];
        primaryLoaded = true;
        emit();
      }
    );
    const unsubscribeFlags = subscribeFlagStates(teamId, emit);
    void loadLegacyRows(teamId).then((rows) => {
      if (!alive || rows.length === 0) return;
      legacy = rows;
      emit();
    });
    created.stop = () => {
      alive = false;
      unsubscribeRows();
      unsubscribeFlags();
    };
    teamFeeds.set(teamId, created);
    feed = created;
  }
  const active = feed;
  active.listeners.add(listener);
  if (active.snapshot.loaded) listener(active.snapshot);
  return () => {
    active.listeners.delete(listener);
    if (active.listeners.size === 0) {
      active.stop();
      if (teamFeeds.get(teamId) === active) teamFeeds.delete(teamId);
    }
  };
}

// ---- T-240 (b): the team's entries from the snapshot route ----

// The fresh copies of the entries THIS device wrote since the snapshot was built, read once each and shared by every mounted list (lib/snapshot/entry-overlay.ts). The
// default program keeps the raw row (its flag states are applied when the list is built, so a later flag change still shows); a program with a port keeps the entry.
type TouchCopy = { raw: RawRow } | { entry: ScoutEntry } | null;
const entryTouchCopies = new Map<string, TouchCopy>();
const entryTouchReads = new Map<string, Promise<void>>();
function readEntryTouchCopy(program: ProgramId, key: string, id: string): Promise<void> {
  let read = entryTouchReads.get(key);
  if (!read) {
    const port = programData(program);
    const load: Promise<TouchCopy> = port?.scoutEntries.getOne
      ? port.scoutEntries.getOne(id).then((entry) => (entry ? { entry } : null))
      : getDoc(doc(db, COLLECTION, id)).then((snap) => (snap.exists() ? { raw: { id: snap.id, data: snap.data() as CsRecord, pending: false } } : null));
    read = load.then(
      (copy) => void entryTouchCopies.set(key, copy),
      (err) => console.warn("scouting entry read failed, keeping the snapshot's copy:", err instanceof Error ? err.message : err)
    );
    entryTouchReads.set(key, read);
  }
  return read;
}

/** Test hook. */
export function resetEntryTouchCopiesForTests(): void {
  entryTouchCopies.clear();
  entryTouchReads.clear();
  convertedMemo = null;
}

/** The snapshot's rows as raw rows: the stamped part, then the legacy part, each id once (the browser's own `mergeRows`). */
function snapshotRawRows(rows: readonly SnapshotDoc[]): RawRow[] {
  const seen = new Set<string>();
  const out: RawRow[] = [];
  for (const r of rows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    out.push({ id: r.id, data: r.data as CsRecord, pending: false });
  }
  return out;
}

// Every mounted list of the same team converts the same snapshot once (a few thousand entries): the last conversion is remembered by its inputs.
let convertedMemo: { rows: readonly SnapshotDoc[]; flags: ReadonlyMap<string, CsFlagState> | null; teamId: string; port: unknown; entries: ScoutEntry[] } | null = null;
function convertSnapshot(rows: readonly SnapshotDoc[], teamId: string, port: ReturnType<typeof programData>, flags: ReadonlyMap<string, CsFlagState>): ScoutEntry[] {
  const flagKey = port ? null : flags;
  if (convertedMemo && convertedMemo.rows === rows && convertedMemo.flags === flagKey && convertedMemo.teamId === teamId && convertedMemo.port === port) return convertedMemo.entries;
  const entries = port?.scoutEntries.snapshotRows ? port.scoutEntries.snapshotRows(rows) : toEntries(snapshotRawRows(rows), teamId, flags);
  convertedMemo = { rows, flags: flagKey, teamId, port, entries };
  return entries;
}

/**
 * Where the team's entries come from. With the `entries` snapshot switch ON (and a team, outside personal mode, and a program that can convert the rows and read one entry)
 * the list is the server's snapshot plus this device's own recent writes, and NO listener on the whole team collection runs; otherwise `direct` and the caller reads
 * Firestore as it always did. Nothing is read while the switch is still unknown (`wait`). A snapshot that fails (not the quota: that keeps what is on screen) or answers
 * for another team falls back to `direct`. The default program's flag states stay their own shared feed (lib/flag-states.ts, itself served by the `flags` snapshot).
 */
function useTeamEntriesSnapshot(teamId: string | null): { mode: "wait" | "snapshot" | "direct"; entries: ScoutEntry[]; loaded: boolean } {
  const program = useProgram();
  const port = useProgramData();
  const decision = useSnapshotDecision("entries");
  const key = `${program}|${teamId ?? ""}`;
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [snap, setSnap] = useState<{ key: string; rows: SnapshotDoc[]; builtAt: number } | null>(null);
  const [tick, setTick] = useState(0);
  const [flagVersion, setFlagVersion] = useState(0);
  const [copyVersion, setCopyVersion] = useState(0);
  const capable = !!teamId && !personalScopeUid() && isFirebaseConfigured() && (!port || (port.scoutEntries.snapshotRows !== undefined && port.scoutEntries.getOne !== undefined));
  const mode: "wait" | "snapshot" | "direct" = !capable ? "direct" : decision === "pending" ? "wait" : decision === "on" && failedKey !== key ? "snapshot" : "direct";

  useEffect(() => {
    if (mode !== "snapshot" || !teamId) return;
    let alive = true;
    const accept = (load: SnapshotLoad) => {
      // The server answers for the caller's ACTIVE team; a different team than this list's (a switch not caught up yet) is not used.
      if (load.teamId !== teamId) throw new SnapshotMismatch("The snapshot is for another team.");
      if (alive) setSnap({ key, rows: load.rows as SnapshotDoc[], builtAt: load.builtAt });
    };
    loadSnapshot("entries", program, teamId).then(
      (load) => {
        try {
          accept(load);
        } catch {
          if (alive) setFailedKey(key);
        }
      },
      (err) => {
        if (!alive) return;
        if (isQuotaFailure(err)) setSnap((prev) => prev ?? { key, rows: [], builtAt: 0 });
        else {
          console.warn("entries snapshot failed, reading Firestore directly:", err instanceof Error ? err.message : err);
          setFailedKey(key);
        }
      }
    );
    const off = onSnapshotRefreshed((dataset, refreshedProgram, load) => {
      if (dataset !== "entries" || refreshedProgram !== program) return;
      try {
        accept(load);
      } catch {
        // another team's rows: ignore
      }
    });
    return () => {
      alive = false;
      off();
    };
  }, [mode, program, teamId, key]);

  // The default program applies its flag states to the rows; they keep their own shared feed.
  useEffect(() => {
    if (mode !== "snapshot" || !teamId || port) return;
    return subscribeFlagStates(teamId, () => setFlagVersion((n) => n + 1));
  }, [mode, teamId, port]);

  useEffect(() => subscribeEntryWrites(() => setTick((n) => n + 1)), []);

  const current = mode === "snapshot" && snap !== null && snap.key === key ? snap : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pending = useMemo(() => (current ? pendingEntryTouches(program, current.builtAt) : []), [current, program, tick]);

  useEffect(() => {
    let alive = true;
    for (const touch of pending) {
      if (touch.deleted) continue;
      const touchId = touchKey(program, touch);
      if (entryTouchCopies.has(touchId)) continue;
      void readEntryTouchCopy(program, touchId, touch.id).then(() => alive && setCopyVersion((n) => n + 1));
    }
    return () => {
      alive = false;
    };
  }, [pending, program]);

  const entries = useMemo(() => {
    if (!current || !teamId) return [];
    const flags = currentFlagStates(teamId);
    const base = convertSnapshot(current.rows, teamId, port, flags);
    const fetched = new Map<string, ScoutEntry | null>();
    for (const touch of pending) {
      const k = touchKey(program, touch);
      if (!entryTouchCopies.has(k)) continue;
      const copy = entryTouchCopies.get(k) ?? null;
      fetched.set(k, copy === null ? null : "entry" in copy ? copy.entry : (toEntries([copy.raw], teamId, flags)[0] ?? null));
    }
    return applyWriteOverlay(base, pending, fetched, program, teamId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, pending, port, program, teamId, copyVersion, flagVersion]);

  return { mode, entries, loaded: current !== null };
}

/**
 * P5: every entry for the whole team, every source/mode: what Scout Accuracy / My Scouting's stats engine needs. One shared
 * listener per team (the rows, the flag states and a one-shot legacy fallback) however many components call this.
 * T-005: App Testing entries are left out unless `includeTest` (an admin's Analytics and the scout page, which then pick the event themselves).
 */
export function useTeamScoutEntries(teamId: string | null, options: { includeTest?: boolean } = {}) {
  const includeTest = options.includeTest === true;
  const data = useProgramData();
  const [state, setState] = useState<TeamSnapshot>({ entries: [], loaded: !isFirebaseConfigured() });
  // A namespaced program's failed read is shown by the page that uses it (the root program's feed keeps logging only).
  const [error, setError] = useState<FirestoreFailure | null>(null);
  const served = useTeamEntriesSnapshot(teamId);

  useEffect(() => {
    if (served.mode !== "direct") return; // served from the snapshot (or waiting to learn whether it is): no Firestore read here
    if (!teamId || !isFirebaseConfigured()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState({ entries: [], loaded: true });
      setError(null);
      return;
    }
    // A namespaced program reads its team's entries through its data port (no legacy rows, no separate flag states: they are on the entry).
    if (data) {
      return data.scoutEntries.subscribeTeam(
        teamId,
        (entries) => {
          setError(null);
          setState({ entries, loaded: true });
        },
        (failure) => {
          // already reported by the port. The daily quota keeps the entries already on screen; any other failure clears them, as before.
          setError(failure);
          setState((prev) => (isQuotaExceeded(failure) ? { entries: prev.entries, loaded: true } : { entries: [], loaded: true }));
        }
      );
    }
    return subscribeTeamFeed(teamId, setState);
  }, [teamId, data, served.mode]);

  const source = served.mode === "snapshot" ? served.entries : served.mode === "wait" ? null : state.entries;
  const entries = useMemo(() => (source === null ? [] : includeTest ? source : withoutTestEntries(source)), [includeTest, source]);
  if (served.mode === "snapshot") return { entries, loaded: served.loaded, error: null as FirestoreFailure | null };
  if (served.mode === "wait") return { entries, loaded: false, error: null as FirestoreFailure | null };
  return { entries, loaded: state.loaded, error };
}

// ---------------------------------------------------------------------------------------------------------------------
// Edits and deletes
// ---------------------------------------------------------------------------------------------------------------------

export type UpdateEntryOptions = {
  /** The team the entry belongs to, for the `scoutingFlagStates` write of a doc that has no `teamId` of its own. */
  teamId?: string;
};

/**
 * Applies an app-shaped patch to a stored entry. The stored doc is read, converted, patched, converted back, and only the
 * top-level fields that changed are merge-written (unknown CS fields are untouched). Flag, dismissal and exclude-from-accuracy
 * changes are written to `scoutingFlagStates/scoutingEntry:<id>`; `excluded` is CS's `excludeFromStats` on the doc itself.
 */
export async function updateEntry(id: string, patch: Partial<ScoutEntry>, options: UpdateEntryOptions = {}, program: ProgramId = DEFAULT_PROGRAM): Promise<void> {
  // A namespaced program stores flags, accuracy and exclusion on the entry itself and writes through its own port.
  const data = programData(program);
  if (data) {
    await data.scoutEntries.update(id, patch);
    noteEntryWrite(program, id);
    return;
  }
  clearLegacyCache(); // this device just changed a row the remembered legacy copy may hold
  noteEntryWrite(program, id);
  const ref = doc(db, COLLECTION, id);
  const flagRef = doc(db, FLAG_COLLECTION, flagStateDocId(id));
  const [snap, flagSnap] = await Promise.all([getDoc(ref), getDoc(flagRef).catch(() => null)]);
  if (!snap.exists()) throw new Error(`Scouting entry ${id} no longer exists.`);
  const existing = snap.data() as CsRecord;
  const flagState = flagSnap && flagSnap.exists() ? (flagSnap.data() as CsFlagState) : null;

  const current = csDocToScoutEntry(id, existing, flagState, { fallbackTeamId: options.teamId });
  if (!current) throw new Error(`Scouting entry ${id} is not a match-scout entry.`);
  const next: ScoutEntry = { ...current, ...patch, id };
  const actorUid = auth.currentUser?.uid;

  const docPatch = scoutEntryToCsPatch(next, existing, { actorUid });
  if (Object.keys(docPatch).length > 0) await setDoc(ref, stripUndefined(docPatch), { merge: true });

  const teamId = str(existing.teamId).trim() || options.teamId || current.teamId;
  const flagPatch = entryFlagStatePatch(next, existing, flagState, { teamId, actorUid });
  if (flagPatch) {
    // stamps updatedAt: entryFlagStatePatch (data/cs/scouting.ts) adds it to every patch (T-281)
    await setDoc(flagRef, stripUndefined(flagPatch), { merge: true });
    void refreshFlagStateDoc(teamId, flagRef.id); // a flag-state store served from the snapshot reads its own write back (T-240 (b))
  }
}

export async function deleteEntry(id: string, program: ProgramId = DEFAULT_PROGRAM): Promise<void> {
  const data = programData(program);
  if (data) {
    await data.scoutEntries.delete(id);
    noteEntryWrite(program, id, { deleted: true });
    return;
  }
  clearLegacyCache();
  await deleteDoc(doc(db, COLLECTION, id));
  noteEntryWrite(program, id, { deleted: true });
  // Best effort: a flag state with no entry is harmless (readers match flag states to entries by id).
  await deleteDoc(doc(db, FLAG_COLLECTION, flagStateDocId(id))).catch(() => {});
}
