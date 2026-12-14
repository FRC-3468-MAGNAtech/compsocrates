"use client";

import {
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from "@/lib/firebase/metered";
import { useEffect, useMemo, useState } from "react";
import { finalizeSessions, usePracticeExtras } from "@/lib/practice-extras";
import { csSessionToPractice, practicePatchToCsFields, type SessionWriteContext } from "@/data/cs/practice";
import { tryClaimDoc } from "@/lib/claim-doc";
import { describeFirestoreError, reportFirestoreError, type FirestoreFailure } from "@/lib/firestore-errors";
import { completedAttemptQuery, ownPausedSessionQuery, scoutSessionsQuery, teamLiveSessionsQuery, teamSessionsQuery } from "@/lib/practice-queries";
import { db, isFirebaseConfigured } from "@/lib/firebase/client";
import { DEFAULT_PROGRAM, type ProgramId } from "@/config/programs/types";
import { programData, useProgramData } from "@/lib/program/data";
import { personalScopeUid } from "@/lib/personal/scope";
import {
  cachedPersonalSession,
  claimPersonalSession,
  deletePersonalSession,
  findPersonalPausedSession,
  getPersonalSession,
  hasCompletedPersonalAttempt,
  listPersonalSessions,
  subscribePersonalSessions,
  updatePersonalSession,
} from "@/lib/personal/practice-store";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { SnapshotMismatch, isQuotaFailure, loadSnapshot, onSnapshotRefreshed, useSnapshotDecision, type SnapshotLoad } from "@/lib/snapshot/client";
import type { SnapshotDoc } from "@/lib/snapshot/model";
import { applySessionOverlay, noteSessionWrite, pendingSessionTouches, subscribeSessionWrites, touchKey } from "@/lib/snapshot/session-overlay";
import type { Difficulty } from "@/lib/difficulty";
import type { MatchType } from "@/lib/events/types";
import { testStamp } from "@/lib/test-account";

export type SessionKind = "solo" | "live" | "lobby";
export type SessionStatus = "in-progress" | "paused" | "completed";
export type SessionMode = "trial" | "competitive" | null;
export type AllianceColor = "red" | "blue";
export type Platform = "pc" | "mobile";

export type SessionFlag = {
  type: string;
  title: string;
  detail: string;
  dismissed: boolean;
};

export type PracticeSession = {
  /** The doc id IS the Session ID (see generateSessionId/claimSessionId below). */
  id: string;
  teamId: string;
  uid: string;
  scoutName: string;
  kind: SessionKind;
  seasonId: string;
  mode: SessionMode;
  difficulty: Difficulty | null;
  libraryMatchId: string | null;
  eventCode: string | null;
  alliance: AllianceColor | null;
  robots: number[];
  status: SessionStatus;
  completedRobots: number[];
  entryIds: string[];
  accuracy: number | null;
  scoutedTotal: number | null;
  penaltyPoints: number | null;
  officialScore: number | null;
  platform: Platform;
  flags: SessionFlag[];
  excluded: boolean;
  /** T-288: saved by a Test Account: left out of every real analytics view, stat, leaderboard and achievement. Absent on real data. */
  isTest?: boolean;
  /** Set only on a session read from CS's own `practiceSessions` docs that was a live-practice snapshot (`isLivePracticeScouting`). Accuracy stats skip these, as old CS did. */
  csLive?: boolean;
  lobbyId: string | null;
  pairId: string | null;
  startedAt: string;
  finishedAt: string | null;
  /**
   * P7, `kind: "live"` only. Solo identifies its match via `libraryMatchId`
   * alone; a live match may never be in the library at all (`libraryMatchId`
   * stays null then), so live sessions record the real match type/number
   * directly. Also doubles as the `liveMatches/{eventCode_matchKey}`
   * presence doc's own key (`lib/match-library.ts`'s `libraryMatchId()`
   * helper, reused purely for its id-formatting).
   */
  matchType: MatchType | null;
  matchNumber: number | null;
  /** P7, `kind: "live"` only — every team on `alliance` (3 for FRC), so "the other robot" (pending/presence/join logic) never needs a fresh FIRST API roster lookup. `robots` itself stays this session's own single scouted team. */
  allianceTeams: number[] | null;
  /** P7, `kind: "live"` only — null for solo/lobby. The pasted livestream link. */
  streamUrl: string | null;
  /** P7: stream position (seconds) when scouting started/ended, when the embed could report it — used to re-watch the match later. Null if not captured (e.g. "Open in a new tab" fallback) or not finished yet. */
  streamStartSec: number | null;
  streamEndSec: number | null;
  /** Schedule-only programs (additive, never stored): why a stored doc could not be read as a whole session ("no team id, unknown status"). Such a session is kept and flagged for an admin, never dropped. */
  malformed?: string;
};

// D1: sessions live in CS's `practiceSessions` (data/cs/practice.ts). An app-written session carries the app's fields (uid, kind, status, ...)
// AND the CS ones (scoutId, eventKey, matchId/Key/Number/Type, scores, epoch-ms timestamps), so CS reads it too; a CS-written snapshot
// reads here as a completed solo session. CS's live-lobby docs share the collection and are not sessions: they are skipped on read.
const COLLECTION = "practiceSessions";

const SESSION_ID_PREFIXES: Record<SessionKind, string> = { solo: "PS-", live: "LV-", lobby: "LB-" };
// No 0/O/1/I — unambiguous when read off a screen or written down.
const SESSION_ID_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const SESSION_ID_SUFFIX_LENGTH = 6;

function randomSuffix(): string {
  let out = "";
  for (let i = 0; i < SESSION_ID_SUFFIX_LENGTH; i++) {
    out += SESSION_ID_ALPHABET[Math.floor(Math.random() * SESSION_ID_ALPHABET.length)];
  }
  return out;
}

/** A readable, random candidate Session ID — PS-/LV-/LB- plus 6 unambiguous characters. Pure; does not check or reserve uniqueness (see claimSessionId). */
export function generateSessionId(kind: SessionKind): string {
  return `${SESSION_ID_PREFIXES[kind]}${randomSuffix()}`;
}

/**
 * Generates a `${prefix}XXXXXX` candidate id and atomically reserves it as
 * a doc in `collectionName`, retrying with a fresh candidate on the rare
 * collision — a bare random-string pick alone can't stop two concurrent
 * callers from both choosing the same free id before either writes
 * anything. Shared by `claimSessionId` (practiceSessions) and `lib/lobby.ts`'s
 * `claimLobbyId` (lobbies, P8) — same scheme, two collections.
 */
export async function claimUniqueDocId(
  collectionName: string,
  prefix: string,
  initialData: Record<string, unknown>,
  maxAttempts = 5
): Promise<string> {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate = `${prefix}${randomSuffix()}`;
    if (await tryClaimDoc(db, collectionName, candidate, initialData)) return candidate;
  }
  throw new Error(`Couldn't generate a unique id in ${collectionName} — try again.`);
}

/**
 * Generates a Session ID and atomically reserves it as a (minimal, valid)
 * `practiceSessions/{id}` doc (see `claimUniqueDocId` above). The caller
 * (P4) follows up with further writes to fill in the rest of the session
 * once more context is known (library match, alliance, robots, ...).
 */
export async function claimSessionId(teamId: string, uid: string, kind: SessionKind, maxAttempts = 5, program: ProgramId = DEFAULT_PROGRAM): Promise<string> {
  // An account with no team practises in its own private path (no team id anywhere).
  const personalUid = personalScopeUid();
  if (personalUid) return claimPersonalSession(program, personalUid, maxAttempts);
  const port = programData(program)?.practice;
  // T-288: a Test Account's session is test data.
  const stamp = testStamp(program);
  if (port) {
    const id = await port.claimSession(teamId, uid, kind, stamp);
    noteSessionWrite(program, id);
    return id;
  }
  const id = await claimUniqueDocId(
    COLLECTION,
    SESSION_ID_PREFIXES[kind],
    {
      teamId,
      uid,
      kind,
      status: "in-progress" satisfies SessionStatus,
      // CS fields (epoch ms, as CS writes them): the scout's uid, the live flag, and the time CS sorts on.
      scoutId: uid,
      isLivePracticeScouting: kind === "live",
      startedAt: Date.now(),
      timestamp: Date.now(),
      createdAt: serverTimestamp(),
      ...stamp,
    },
    maxAttempts
  );
  noteSessionWrite(program, id);
  return id;
}

/** A `practiceSessions` doc as a session; null for a doc that is not one (CS's live-lobby docs). */
function toSession(id: string, data: Record<string, unknown>): PracticeSession | null {
  return csSessionToPractice(id, data);
}

const isSession = (s: PracticeSession | null): s is PracticeSession => s !== null;

/**
 * Merge-updates a session. The patch is written together with its CS-named counterparts (`practicePatchToCsFields`), so the doc stays
 * readable by CS: pass `context` (the library match, the session kind) when the patch sets the match, since the CS match fields come
 * from the match and the patch alone does not carry them.
 */
export async function updatePracticeSession(sessionId: string, patch: Partial<PracticeSession>, context?: SessionWriteContext, program: ProgramId = DEFAULT_PROGRAM): Promise<void> {
  const personalUid = personalScopeUid();
  if (personalUid) return updatePersonalSession(program, personalUid, sessionId, patch);
  const port = programData(program)?.practice;
  if (port) await port.updateSession(sessionId, patch);
  else await updateDoc(doc(db, COLLECTION, sessionId), { ...patch, ...practicePatchToCsFields(patch, context) });
  // A list served from a snapshot lays this device's own writes over it (lib/snapshot/session-overlay.ts).
  noteSessionWrite(program, sessionId);
}

export async function getPracticeSession(sessionId: string, program: ProgramId = DEFAULT_PROGRAM): Promise<PracticeSession | null> {
  const personalUid = personalScopeUid();
  if (personalUid) return getPersonalSession(program, personalUid, sessionId);
  const port = programData(program)?.practice;
  if (port) return port.getSession(sessionId);
  const snap = await getDoc(doc(db, COLLECTION, sessionId));
  return snap.exists() ? toSession(snap.id, snap.data()) : null;
}

/** Realtime subscription to one session — for the in-progress scouting screen (P4) or a shared lobby view. */
export function usePracticeSession(sessionId: string | null) {
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [loaded, setLoaded] = useState(() => !isFirebaseConfigured());
  const port = useProgramData()?.practice;
  const program = useProgram();
  const personalUid = personalScopeUid();

  useEffect(() => {
    if (!sessionId || !isFirebaseConfigured()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSession(null);
      setLoaded(true);
      return;
    }
    if (personalUid) {
      // A private session: read once, then follow this device's own updates (no listener: nobody else writes it).
      let alive = true;
      const sync = () => {
        const held = cachedPersonalSession(program, personalUid, sessionId);
        if (held && alive) setSession(held);
      };
      sync();
      void getPersonalSession(program, personalUid, sessionId)
        .then((s) => alive && (setSession(s), setLoaded(true)))
        .catch(() => alive && (setSession(null), setLoaded(true)));
      const stop = subscribePersonalSessions(sync);
      return () => {
        alive = false;
        stop();
      };
    }
    if (port) {
      return port.subscribeSession(
        sessionId,
        (next) => {
          setSession(next);
          setLoaded(true);
        },
        () => {
          setSession(null);
          setLoaded(true);
        }
      );
    }
    const unsubscribe = onSnapshot(
      doc(db, COLLECTION, sessionId),
      (snap) => {
        setSession(snap.exists() ? toSession(snap.id, snap.data()) : null);
        setLoaded(true);
      },
      (err) => {
        console.error("practiceSessions/{sessionId} subscription failed:", err);
        setSession(null);
        setLoaded(true);
      }
    );
    return unsubscribe;
  }, [sessionId, port, personalUid, program]);

  return { session, loaded };
}

// ---- Read reduction 2b: the team's sessions from the snapshot route ----

// The fresh copies of the documents THIS device wrote since the snapshot was built, read once each and shared by every mounted list (`session-overlay.ts`).
const touchCopies = new Map<string, PracticeSession | null>();
const touchReads = new Map<string, Promise<void>>();
function readTouchCopy(program: ProgramId, key: string, id: string): Promise<void> {
  let read = touchReads.get(key);
  if (!read) {
    read = getPracticeSession(id, program).then(
      (copy) => void touchCopies.set(key, copy),
      (err) => console.warn("practice session read failed, keeping the snapshot's copy:", err instanceof Error ? err.message : err)
    );
    touchReads.set(key, read);
  }
  return read;
}

/** Test hook. */
export function resetSessionTouchCopiesForTests(): void {
  touchCopies.clear();
  touchReads.clear();
}

/**
 * Where a list of the team's sessions comes from. With the `sessions` snapshot switch ON (and a team, outside personal mode, and a program that can convert the rows) the
 * list is the server's snapshot plus this device's own recent writes; otherwise `direct` and the caller reads Firestore as it always did. Nothing is read while the switch
 * is still unknown (`wait`). A snapshot that fails (not the quota: that keeps what is on screen) or answers for another team falls back to `direct`.
 */
function useTeamSessionsSnapshot(teamId: string | null, personal: boolean): { mode: "wait" | "snapshot" | "direct"; sessions: PracticeSession[]; loaded: boolean } {
  const program = useProgram();
  const port = useProgramData()?.practice;
  const decision = useSnapshotDecision("sessions");
  const key = `${program}|${teamId ?? ""}`;
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [snap, setSnap] = useState<{ key: string; rows: SnapshotDoc[]; builtAt: number } | null>(null);
  const [tick, setTick] = useState(0);
  const [copyVersion, setCopyVersion] = useState(0);
  const capable = !!teamId && !personal && isFirebaseConfigured() && (!port || port.snapshotRows !== undefined);
  const mode: "wait" | "snapshot" | "direct" = !capable ? "direct" : decision === "pending" ? "wait" : decision === "on" && failedKey !== key ? "snapshot" : "direct";

  useEffect(() => {
    if (mode !== "snapshot" || !teamId) return;
    let alive = true;
    const accept = (load: SnapshotLoad) => {
      // The server answers for the caller's ACTIVE team; a different team than this list's (a switch not caught up yet) is not used.
      if (load.teamId !== teamId) throw new SnapshotMismatch("The snapshot is for another team.");
      if (alive) setSnap({ key, rows: load.rows as SnapshotDoc[], builtAt: load.builtAt });
    };
    loadSnapshot("sessions", program, teamId).then(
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
          console.warn("sessions snapshot failed, reading Firestore directly:", err instanceof Error ? err.message : err);
          setFailedKey(key);
        }
      }
    );
    const off = onSnapshotRefreshed((dataset, refreshedProgram, load) => {
      if (dataset !== "sessions" || refreshedProgram !== program) return;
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

  useEffect(() => subscribeSessionWrites(() => setTick((n) => n + 1)), []);

  const current = mode === "snapshot" && snap !== null && snap.key === key ? snap : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pending = useMemo(() => (current ? pendingSessionTouches(program, current.builtAt) : []), [current, program, tick]);

  useEffect(() => {
    let alive = true;
    for (const touch of pending) {
      if (touch.deleted) continue;
      const touchId = touchKey(program, touch);
      if (touchCopies.has(touchId)) continue;
      void readTouchCopy(program, touchId, touch.id).then(() => alive && setCopyVersion((n) => n + 1));
    }
    return () => {
      alive = false;
    };
  }, [pending, program]);

  const sessions = useMemo(() => {
    if (!current || !teamId) return [];
    const base = port?.snapshotRows ? port.snapshotRows(current.rows) : current.rows.map((r) => toSession(r.id, r.data)).filter(isSession);
    return applySessionOverlay(base, pending, touchCopies, program, teamId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, pending, port, program, teamId, copyVersion]);

  return { mode, sessions, loaded: current !== null };
}

/**
 * Realtime subscription to every `solo` session for the team — what
 * Practice Scouting's Match Select (P4) uses to compute each (match,
 * alliance) row's Fresh/Opened/Scouted status team-wide. Simpler and more
 * robust than querying per `libraryMatchId` (which would hit Firestore's
 * 30-value `in`-query cap for a large library): one subscription, status
 * computed client-side.
 */
function useTeamPracticeSessionsBase(teamId: string | null) {
  const [sessions, setSessions] = useState<PracticeSession[]>([]);
  const [loaded, setLoaded] = useState(() => !isFirebaseConfigured());
  const [error, setError] = useState<FirestoreFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const port = useProgramData()?.practice;
  const program = useProgram();
  const personalUid = personalScopeUid();
  const served = useTeamSessionsSnapshot(teamId, !!personalUid);

  useEffect(() => {
    if (served.mode !== "direct") return; // served from the snapshot (or waiting to learn whether it is): no Firestore read here
    if (personalUid && isFirebaseConfigured()) {
      // A private practice list for Match Select: ONE read (no listener) of the person's own sessions.
      let alive = true;
      listPersonalSessions(program, personalUid).then(
        (all) => alive && (setSessions(all.filter((s) => s.kind === "solo")), setLoaded(true)),
        (err) => {
          if (!alive) return;
          setError(describeFirestoreError("Couldn't load your practice sessions", err, "personalPractice sessions"));
          setSessions([]);
          setLoaded(true);
        }
      );
      return () => {
        alive = false;
      };
    }
    if (!teamId || !isFirebaseConfigured()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSessions([]);
      setLoaded(true);
      return;
    }
    setError(null);
    if (port) {
      // A program with its own session store: team-wide (teamId ==, never by event); a failed read is an error, not an empty list. A doc that could not be
      // read as a whole session is kept (flagged malformed), not dropped.
      return port.subscribeTeamSessions(
        teamId,
        (all) => {
          setSessions(all.filter((s) => s.kind === "solo"));
          setLoaded(true);
        },
        (failure) => {
          setError(failure);
          setSessions([]);
          setLoaded(true);
        }
      );
    }
    const unsubscribe = onSnapshot(
      // CS's own snapshots carry no `kind`, so the team's sessions are read and filtered here instead of querying `kind == "solo"`.
      teamSessionsQuery(db, teamId),
      (snap) => {
        setSessions(snap.docs.map((d) => toSession(d.id, d.data())).filter(isSession).filter((s) => s.kind === "solo"));
        setLoaded(true);
      },
      (err) => {
        const path = `practiceSessions where teamId == ${teamId}, kind == "solo"`;
        reportFirestoreError("team practiceSessions subscription failed", err, path);
        setError(describeFirestoreError("Couldn't load practice sessions", err, path));
        setSessions([]);
        setLoaded(true);
      }
    );
    return unsubscribe;
  }, [teamId, attempt, port, personalUid, program, served.mode]);

  const soloServed = useMemo(() => served.sessions.filter((s) => s.kind === "solo"), [served.sessions]);
  if (served.mode === "snapshot") return { sessions: soloServed, loaded: served.loaded, error: null as FirestoreFailure | null, retry: () => setAttempt((n) => n + 1) };
  if (served.mode === "wait") return { sessions: [] as PracticeSession[], loaded: false, error: null as FirestoreFailure | null, retry: () => setAttempt((n) => n + 1) };
  return { sessions, loaded, error, retry: () => setAttempt((n) => n + 1) };
}

/**
 * Realtime subscription to every `live` session for the team (P7) — what
 * the Pending Robots list and the Presence panel's "is this alliance fully
 * covered" checks read, team-wide (not just the caller's own), same
 * reasoning as `useTeamPracticeSessions`.
 */
export function useTeamLiveSessions(teamId: string | null, ownUid?: string | null) {
  const [sessions, setSessions] = useState<PracticeSession[]>([]);
  const [loaded, setLoaded] = useState(() => !isFirebaseConfigured());
  // A program without live practice reads nothing here (no live session store exists for it).
  const liveConnected = useProgramConfig().connection.features.live;
  const port = useProgramData()?.practice;

  useEffect(() => {
    if (!teamId || !liveConnected || !isFirebaseConfigured()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSessions([]);
      setLoaded(true);
      return;
    }
    if (port) {
      // A program with its own session store: `teamId ==` and `kind == "live"`; a failed read is reported by the port (the list is empty meanwhile).
      return port.subscribeTeamLiveSessions(
        teamId,
        (list) => {
          setSessions(list);
          setLoaded(true);
        },
        () => {
          setSessions([]);
          setLoaded(true);
        },
        ownUid ?? undefined
      );
    }
    const unsubscribe = onSnapshot(
      teamLiveSessionsQuery(db, teamId, ownUid ?? undefined),
      (snap) => {
        setSessions(snap.docs.map((d) => toSession(d.id, d.data())).filter(isSession));
        setLoaded(true);
      },
      (err) => {
        reportFirestoreError("team live practiceSessions subscription failed", err, `practiceSessions where teamId == ${teamId}, kind == "live"`);
        setSessions([]);
        setLoaded(true);
      }
    );
    return unsubscribe;
  }, [teamId, ownUid, liveConnected, port]);

  return { sessions, loaded };
}

/**
 * Realtime, every `practiceSessions` doc for the team regardless of `kind`
 * or `status` (P9) — what the Admin Panel's Sessions/Rescore tabs and Match
 * Analytics' practice view need, since those tools work across solo/live/
 * lobby sessions at once rather than one kind at a time like
 * `useTeamPracticeSessions`/`useTeamLiveSessions` do.
 */
function useAllTeamPracticeSessionsBase(teamId: string | null) {
  const [error, setError] = useState<FirestoreFailure | null>(null);
  const [sessions, setSessions] = useState<PracticeSession[]>([]);
  const [loaded, setLoaded] = useState(() => !isFirebaseConfigured());
  const port = useProgramData()?.practice;
  const served = useTeamSessionsSnapshot(teamId, !!personalScopeUid());

  useEffect(() => {
    if (served.mode !== "direct") return; // served from the snapshot (or waiting to learn whether it is): no Firestore read here
    if (!teamId || !isFirebaseConfigured()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSessions([]);
      setLoaded(true);
      return;
    }
    if (port) {
      setError(null);
      return port.subscribeTeamSessions(
        teamId,
        (all) => {
          setSessions(all);
          setLoaded(true);
        },
        (failure) => {
          setError(failure);
          setSessions([]);
          setLoaded(true);
        }
      );
    }
    const unsubscribe = onSnapshot(
      teamSessionsQuery(db, teamId),
      (snap) => {
        setSessions(snap.docs.map((d) => toSession(d.id, d.data())).filter(isSession));
        setLoaded(true);
      },
      (err) => {
        const path = `practiceSessions where teamId == ${teamId}`;
        reportFirestoreError("all team practiceSessions subscription failed", err, path);
        setError(describeFirestoreError("Couldn't load practice sessions", err, path));
        setSessions([]);
        setLoaded(true);
      }
    );
    return unsubscribe;
  }, [teamId, port, served.mode]);

  if (served.mode === "snapshot") return { sessions: served.sessions, loaded: served.loaded, error: null as FirestoreFailure | null };
  if (served.mode === "wait") return { sessions: [] as PracticeSession[], loaded: false, error: null as FirestoreFailure | null };
  return { sessions, loaded, error };
}

/** At most one paused session per user (spec) — realtime, so the Resume banner updates if it's resolved from another tab. */
export function useOwnPausedSession(teamId: string | null, uid: string | null) {
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [loaded, setLoaded] = useState(() => !isFirebaseConfigured());
  const [error, setError] = useState<FirestoreFailure | null>(null);
  const port = useProgramData()?.practice;
  const program = useProgram();
  const personalUid = personalScopeUid();

  useEffect(() => {
    if (personalUid && isFirebaseConfigured()) {
      // A private paused session: ONE query when the page opens (no listener).
      let alive = true;
      findPersonalPausedSession(program, personalUid).then(
        (found) => alive && (setSession(found), setLoaded(true)),
        (err) => {
          if (!alive) return;
          setError(describeFirestoreError("Couldn't check for a paused session", err, "personalPractice sessions"));
          setSession(null);
          setLoaded(true);
        }
      );
      return () => {
        alive = false;
      };
    }
    if (!teamId || !uid || !isFirebaseConfigured()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSession(null);
      setLoaded(true);
      return;
    }
    if (port) {
      setError(null);
      return port.subscribeOwnPaused(
        teamId,
        uid,
        (next) => {
          setSession(next);
          setLoaded(true);
        },
        (failure) => {
          // A failed read is an error to show, not "nothing paused": the scout is told, so they do not start over by mistake.
          setError(failure);
          setSession(null);
          setLoaded(true);
        }
      );
    }
    const unsubscribe = onSnapshot(
      ownPausedSessionQuery(db, teamId, uid),
      (snap) => {
        const first = snap.docs[0];
        setSession(first ? toSession(first.id, first.data()) : null);
        setLoaded(true);
      },
      (err) => {
        reportFirestoreError("own paused practiceSessions subscription failed", err, `practiceSessions where teamId == ${teamId}, uid == ${uid}, status == "paused"`);
        setSession(null);
        setLoaded(true);
      }
    );
    return unsubscribe;
  }, [teamId, uid, port, personalUid, program]);

  return { session, loaded, error };
}

/** One-shot check for the "Repeat Attempt" flag — has this uid already completed this exact alliance+match before? */
export async function hasCompletedAttemptBefore(
  teamId: string,
  uid: string,
  libraryMatchId: string,
  alliance: AllianceColor,
  program: ProgramId = DEFAULT_PROGRAM
): Promise<boolean> {
  const personalUid = personalScopeUid();
  if (personalUid) return hasCompletedPersonalAttempt(program, personalUid, libraryMatchId, alliance);
  const port = programData(program)?.practice;
  if (port) return port.hasCompletedAttempt(teamId, uid, libraryMatchId, alliance);
  const snap = await getDocs(completedAttemptQuery(db, teamId, uid, libraryMatchId, alliance));
  if (!snap.empty) return true;
  // A CS-written snapshot has no `status` / `uid`: look through the scout's sessions by `scoutId` for the same match and alliance.
  try {
    const own = await getDocs(scoutSessionsQuery(db, teamId, uid));
    return own.docs.some((d) => {
      const s = csSessionToPractice(d.id, d.data(), teamId);
      return s !== null && s.status === "completed" && s.libraryMatchId === libraryMatchId && s.alliance === alliance;
    });
  } catch (err) {
    console.warn("scout practiceSessions lookup failed:", err);
    return false;
  }
}

/**
 * Deletes a session the caller owns while it's still in-progress or
 * paused — backs "Change Match," "Cancel"/"End Session" (discard without
 * saving), and the Resume banner's "Discard" button. Never allowed once
 * completed (see firestore.rules) — P4 extends P3's `allow delete: if
 * false` for exactly this.
 */
export async function deletePracticeSession(sessionId: string, program: ProgramId = DEFAULT_PROGRAM): Promise<void> {
  const personalUid = personalScopeUid();
  if (personalUid) return deletePersonalSession(program, personalUid, sessionId);
  const port = programData(program)?.practice;
  if (port) await port.deleteSession(sessionId);
  else await deleteDoc(doc(db, COLLECTION, sessionId));
  noteSessionWrite(program, sessionId, { deleted: true });
}

export type ScoutingCategory = "trial" | "competitive" | "real-event";

type CategoryInput =
  | { source: "event" | "practice" | "live"; mode: SessionMode }
  | { kind: SessionKind; mode: SessionMode };

/** Shared by scoutEntries (source-based) and practiceSessions (kind-based) — a "live" kind/source is always "real-event", matching an in-person or synchronized real competition, never a recorded library match. */
export function getCategory(input: CategoryInput): ScoutingCategory {
  const isRealEvent = "source" in input ? input.source === "event" || input.source === "live" : input.kind === "live";
  if (isRealEvent) return "real-event";
  return input.mode ?? "trial";
}

/**
 * The team's solo practice sessions as old CS saw them: the `teamId ==` query plus the sessions of team members saved with an
 * empty team id, owners resolved by name, and exclusions applied (lib/practice-extras.ts, vault/FIREBASE_FINDINGS).
 */
export function useTeamPracticeSessions(teamId: string | null) {
  const base = useTeamPracticeSessionsBase(teamId);
  // A program with its own session store has nothing the team query misses (new data, flags on the session): no member-matching extras are read.
  const ownStore = useProgramData()?.practice != null;
  const extras = usePracticeExtras(ownStore ? null : teamId);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sessions = useMemo(() => (ownStore ? base.sessions : finalizeSessions(base.sessions, extras).filter((s) => s.kind === "solo")), [ownStore, base.sessions, extras.sessions, extras.excluded, extras.members]);
  return { sessions, loaded: base.loaded && extras.loaded, error: base.error ?? extras.error, retry: base.retry };
}

/** Every session of the team, any kind, with the same extras as `useTeamPracticeSessions`. */
export function useAllTeamPracticeSessions(teamId: string | null) {
  const base = useAllTeamPracticeSessionsBase(teamId);
  const ownStore = useProgramData()?.practice != null;
  const extras = usePracticeExtras(ownStore ? null : teamId);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const sessions = useMemo(() => (ownStore ? base.sessions : finalizeSessions(base.sessions, extras)), [ownStore, base.sessions, extras.sessions, extras.excluded, extras.members]);
  return { sessions, loaded: base.loaded && extras.loaded, error: base.error ?? extras.error };
}
