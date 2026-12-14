import { resolveLobbyPairScoring } from "@/lib/lobby/scoring";
import { resolveLiveAllianceScoring } from "@/lib/live/scoring";
import { calculateScore, storableScore } from "@/lib/forms/scoring";
import { entryValues } from "@/lib/forms/entry-values";
import { builtinFormResolver, type FormResolver } from "@/lib/forms/resolver";
import { updateEntry, type ScoutEntry } from "@/lib/scout-entries";
import { DEFAULT_PROGRAM, type ProgramId } from "@/config/programs/types";
import { runRescoreWrites } from "@/lib/admin/rescore-apply";
import { updatePracticeSession, type PracticeSession } from "@/lib/practice-sessions";
import type { LibraryMatch } from "@/lib/match-library";
import type { EventMatch } from "@/lib/events/types";

export type SessionRescoreFilter = {
  seasonId?: string | null;
  eventCode?: string | null;
  /** ISO — compared against the session's own `startedAt`. */
  dateFrom?: string | null;
  dateTo?: string | null;
  /** T-317: only these sessions (one session and its lobby or live partners, `sessionGroupOf`); the other filters still apply. */
  sessionIds?: ReadonlySet<string> | null;
};

export type SessionRescoreOptions = {
  /**
   * Keep an admin's dismissal of a flag that is raised again (same `type`). A program whose flags live on the session document keeps its admins' decisions
   * through a rescore; the default program's rescore is unchanged (it writes the freshly evaluated flags, as it always has).
   */
  preserveDismissed?: boolean;
};

/** The freshly evaluated flags with an admin's earlier dismissal kept on every flag of the same type that is raised again. Pure. */
export function keepDismissedFlags(previous: PracticeSession["flags"], next: PracticeSession["flags"]): PracticeSession["flags"] {
  return next.map((f) => (previous.some((p) => p.type === f.type && p.dismissed) ? { ...f, dismissed: true } : f));
}

export type SessionRescorePatch = {
  /** One session for solo, two for a lobby pair or a live alliance pair. */
  sessionIds: string[];
  kind: "solo" | "lobby" | "live";
  matchLabel: string;
  scoutNames: string[];
  /** `session.accuracy` (0-100) before/after — null if it couldn't be resolved either time. */
  before: number | null;
  after: number | null;
  sessionWrites: { sessionId: string; patch: Partial<PracticeSession> }[];
  entryWrites: { entryId: string; patch: Partial<ScoutEntry> }[];
};

function matchesFilter(session: PracticeSession, filter: SessionRescoreFilter): boolean {
  if (filter.sessionIds && !filter.sessionIds.has(session.id)) return false;
  if (filter.seasonId && session.seasonId !== filter.seasonId) return false;
  if (filter.eventCode && session.eventCode !== filter.eventCode) return false;
  if (filter.dateFrom && session.startedAt < filter.dateFrom) return false;
  if (filter.dateTo && session.startedAt > filter.dateTo) return false;
  return true;
}

export type { FormResolver };

/**
 * T-317: one session and the sessions scored with it: a lobby pair shares its lobby and pair, a live alliance its match and alliance; a solo session stands
 * alone. Empty when no session has that id. Pure.
 */
export function sessionGroupOf(sessions: readonly PracticeSession[], sessionId: string): PracticeSession[] {
  const target = sessions.find((s) => s.id === sessionId.trim());
  if (!target) return [];
  if (target.kind === "lobby" && target.lobbyId && target.pairId) return sessions.filter((s) => s.kind === "lobby" && s.lobbyId === target.lobbyId && s.pairId === target.pairId);
  if (target.kind === "live" && target.eventCode && target.matchType && target.matchNumber !== null && target.alliance) {
    return sessions.filter((s) => s.kind === "live" && s.eventCode === target.eventCode && s.matchType === target.matchType && s.matchNumber === target.matchNumber && s.alliance === target.alliance);
  }
  return [target];
}

const MATCH_PREFIX_TYPE: Record<string, EventMatch["type"]> = { P: "Practice", Q: "Qualification", F: "Playoff", SF: "Playoff" };

/** T-317: "Q12", "q 12", "SF5" or "F14" -> the match an event rescore is limited to; null when it is not one. Pure. */
export function parseRescoreMatch(text: string): { matchType: EventMatch["type"]; matchNumber: number } | null {
  const m = /^(SF|[PQF])\s*(\d+)$/i.exec(text.trim());
  if (!m) return null;
  const matchNumber = Number(m[2]);
  return matchNumber > 0 ? { matchType: MATCH_PREFIX_TYPE[m[1].toUpperCase()], matchNumber } : null;
}

/** Recalculates one entry's `score` from its stored values (whichever shape they were stored in) under the resolved form's scoring: the schema-driven step every rescore starts with. An entry whose form can't be found keeps its score. */
function rescoredEntry(entry: ScoutEntry, resolveForm: FormResolver): ScoutEntry {
  const form = resolveForm(entry);
  if (!form) return entry;
  const score = storableScore(calculateScore(form, entryValues(entry, form)));
  return { ...entry, score };
}

function entryScoreWrite(original: ScoutEntry, rescored: ScoutEntry): { entryId: string; patch: Partial<ScoutEntry> } | null {
  if (JSON.stringify(original.score) === JSON.stringify(rescored.score)) return null;
  return { entryId: original.id, patch: { score: rescored.score } };
}

function matchLabelFor(session: PracticeSession): string {
  return session.matchType && session.matchNumber !== null ? `${session.matchType} ${session.matchNumber}` : (session.libraryMatchId ?? "?");
}

/**
 * Builds the full dry-run/apply plan for rescoring every completed solo,
 * lobby, and live session that matches `filter` — pure given already-fetched
 * data, so the Admin Panel's dry-run preview and its "Apply" step always
 * agree (same plan, just whether `applySessionRescorePlan` runs after).
 *
 * Reuses `lib/lobby/scoring.ts`'s `resolveLobbyPairScoring` for BOTH solo and
 * lobby sessions — despite the name, it's generic over any two same-alliance
 * entries scored against a `LibraryMatch`.
 * Live sessions reuse `resolveLiveAllianceScoring` against freshly-passed-in
 * `EventMatch` data instead (the caller fetches that via the `getMatchesForEvent`
 * Server Action, same as `recomputeForEvent` does for real-event entries).
 *
 * `priorCompletedAttempt` is always passed as `false` — reconstructing
 * whether a *historical* session was a repeat attempt as of when it was
 * originally scored isn't attempted.
 */
export function buildSessionRescorePlan(
  sessions: PracticeSession[],
  entries: ScoutEntry[],
  libraryMatchesById: Map<string, LibraryMatch>,
  liveMatchesByKey: Map<string, EventMatch>,
  filter: SessionRescoreFilter,
  resolveForm: FormResolver = builtinFormResolver,
  options: SessionRescoreOptions = {}
): SessionRescorePatch[] {
  const keepDismissed = (previous: PracticeSession, flags: PracticeSession["flags"]): PracticeSession["flags"] => (options.preserveDismissed ? keepDismissedFlags(previous.flags, flags) : flags);
  const entriesBySessionId = new Map<string, ScoutEntry[]>();
  for (const e of entries) {
    if (!e.sessionId) continue;
    const list = entriesBySessionId.get(e.sessionId) ?? [];
    list.push(e);
    entriesBySessionId.set(e.sessionId, list);
  }

  const completed = sessions.filter((s) => s.status === "completed" && matchesFilter(s, filter));
  const patches: SessionRescorePatch[] = [];

  // Solo: one session owns every robot's entries (3 for FRC).
  for (const session of completed.filter((s) => s.kind === "solo")) {
    if (!session.libraryMatchId || !session.alliance) continue;
    const match = libraryMatchesById.get(session.libraryMatchId);
    const sessionEntries = entriesBySessionId.get(session.id) ?? [];
    if (!match || sessionEntries.length !== session.robots.length) continue;
    // No official score yet (a scheduled match nobody has scored): there is nothing to compare with, so nothing is rewritten (the session keeps what it has; never a 0).
    if (match.alliances[session.alliance].scoreKnown === false) continue;
    const rescored = sessionEntries.map((e) => rescoredEntry(e, resolveForm));
    const result = resolveLobbyPairScoring(match, session.alliance, rescored, session.mode, false);

    const entryWrites = sessionEntries
      .map((orig, i) => entryScoreWrite(orig, rescored[i]))
      .filter((w): w is NonNullable<typeof w> => w !== null);

    patches.push({
      sessionIds: [session.id],
      kind: "solo",
      matchLabel: matchLabelFor(session),
      scoutNames: [session.scoutName],
      before: session.accuracy,
      after: result.accuracy,
      sessionWrites: [
        {
          sessionId: session.id,
          patch: { accuracy: result.accuracy, scoutedTotal: result.scoutedTotal, officialScore: result.officialScore, penaltyPoints: result.penaltyPoints, flags: keepDismissed(session, result.flags) },
        },
      ],
      entryWrites,
    });
  }

  // Lobby: the group's sessions (one per player: 3 for FRC) share a pairId.
  const lobbyGroups = new Map<string, PracticeSession[]>();
  for (const session of completed.filter((s) => s.kind === "lobby")) {
    if (!session.lobbyId || !session.pairId) continue;
    const key = `${session.lobbyId}|${session.pairId}`;
    const list = lobbyGroups.get(key) ?? [];
    list.push(session);
    lobbyGroups.set(key, list);
  }
  for (const group of lobbyGroups.values()) {
    const [a] = group;
    if (!a.libraryMatchId || !a.alliance) continue;
    const match = libraryMatchesById.get(a.libraryMatchId);
    // A complete group has one session per robot on the alliance, as the match itself lists them.
    if (!match || group.length !== match.alliances[a.alliance].teams.length) continue;
    if (match.alliances[a.alliance].scoreKnown === false) continue;
    const groupEntries = group.map((s) => (entriesBySessionId.get(s.id) ?? [])[0]);
    if (groupEntries.some((e) => !e)) continue;
    const originals = groupEntries as ScoutEntry[];
    const rescoredAll = originals.map((e) => rescoredEntry(e, resolveForm));
    const result = resolveLobbyPairScoring(match, a.alliance, rescoredAll, a.mode, false);

    const entryWrites = originals.map((orig, i) => entryScoreWrite(orig, rescoredAll[i])).filter((w): w is NonNullable<typeof w> => w !== null);
    const sessionPatch = { accuracy: result.accuracy, scoutedTotal: result.scoutedTotal, officialScore: result.officialScore, penaltyPoints: result.penaltyPoints, flags: result.flags };

    patches.push({
      sessionIds: group.map((s) => s.id),
      kind: "lobby",
      matchLabel: matchLabelFor(a),
      scoutNames: group.map((s) => s.scoutName),
      before: a.accuracy,
      after: result.accuracy,
      sessionWrites: group.map((s) => ({ sessionId: s.id, patch: { ...sessionPatch, flags: keepDismissed(s, sessionPatch.flags) } })),
      entryWrites,
    });
  }

  // Live: the alliance's sessions (one per robot: 3 for FRC) share eventCode+matchType+matchNumber+alliance.
  const liveGroups = new Map<string, PracticeSession[]>();
  for (const session of completed.filter((s) => s.kind === "live")) {
    if (!session.eventCode || !session.matchType || session.matchNumber === null || !session.alliance) continue;
    const key = `${session.eventCode}|${session.matchType}|${session.matchNumber}|${session.alliance}`;
    const list = liveGroups.get(key) ?? [];
    list.push(session);
    liveGroups.set(key, list);
  }
  for (const group of liveGroups.values()) {
    const [a] = group;
    const matchKey = `${a.eventCode}|${a.matchType}|${a.matchNumber}`;
    const match = liveMatchesByKey.get(matchKey);
    if (!match || !a.alliance) continue;
    // A complete group has one session per robot on the alliance, as the official match lists them.
    if (group.length !== (a.alliance === "red" ? match.redTeams : match.blueTeams).length) continue;
    const groupEntries = group.map((s) => (entriesBySessionId.get(s.id) ?? [])[0]);
    if (groupEntries.some((e) => !e)) continue;
    const originals = groupEntries as ScoutEntry[];
    const rescoredAll = originals.map((e) => rescoredEntry(e, resolveForm));
    const result = resolveLiveAllianceScoring(match, a.alliance, rescoredAll, resolveForm(rescoredAll[0]));
    if (!result) continue; // official score not posted

    const entryWrites = originals.map((orig, i) => entryScoreWrite(orig, rescoredAll[i])).filter((w): w is NonNullable<typeof w> => w !== null);
    // Live entries also get the real-event-style accuracy/autoFlags pair
    // (see `resolveLiveAllianceScoring`'s own doc comment) — always written,
    // regardless of whether the score itself changed.
    for (const id of originals.map((e) => e.id)) {
      entryWrites.push({ entryId: id, patch: { accuracy: result.entryAccuracy, autoFlags: result.entryAutoFlags[id] ?? [] } });
    }
    const sessionPatch = {
      accuracy: result.sessionAccuracy,
      scoutedTotal: result.sessionScoutedTotal,
      officialScore: result.sessionOfficialScore,
      penaltyPoints: result.sessionPenaltyPoints,
      flags: result.sessionFlags,
    };

    patches.push({
      sessionIds: group.map((s) => s.id),
      kind: "live",
      matchLabel: matchLabelFor(a),
      scoutNames: group.map((s) => s.scoutName),
      before: a.accuracy,
      after: result.sessionAccuracy,
      sessionWrites: group.map((s) => ({ sessionId: s.id, patch: sessionPatch })),
      entryWrites,
    });
  }

  return patches;
}

/**
 * A patch is worth surfacing in the dry-run summary when the session's own
 * accuracy actually moves — the one number every row in the preview shows.
 * `entryWrites`/`sessionWrites` still always get applied on "Apply" even for
 * a patch that doesn't "change" by this definition (e.g. a live session
 * whose accuracy/autoFlags get refreshed from the same official score, or a
 * score recalculation that happens to land on the same total).
 */
export function sessionRescorePatchChanges(patch: SessionRescorePatch): boolean {
  return patch.before !== patch.after;
}

/** The fields a rescore may write, by document (everything else, the scouted `values` first of all, is never in a patch). */
export const RESCORE_SESSION_FIELDS = ["accuracy", "scoutedTotal", "officialScore", "penaltyPoints", "flags"] as const;
export const RESCORE_ENTRY_FIELDS = ["score", "accuracy", "autoFlags"] as const;

/** How many sessions the filter selected and what became of them: planned, or skipped (and why). Pure. */
export function summarizeSessionRescore(
  sessions: readonly PracticeSession[],
  patches: readonly SessionRescorePatch[],
  libraryMatchesById: ReadonlyMap<string, LibraryMatch>,
  filter: SessionRescoreFilter
): { selected: number; planned: number; changed: number; skippedNoOfficialScore: number; skippedIncomplete: number } {
  const planned = new Set(patches.flatMap((p) => p.sessionIds));
  const selected = sessions.filter((s) => s.status === "completed" && matchesFilter(s, filter));
  let skippedNoOfficialScore = 0;
  let skippedIncomplete = 0;
  for (const s of selected) {
    if (planned.has(s.id)) continue;
    const alliance = s.libraryMatchId && s.alliance ? libraryMatchesById.get(s.libraryMatchId)?.alliances[s.alliance] : undefined;
    if (alliance?.scoreKnown === false) skippedNoOfficialScore++;
    else skippedIncomplete++;
  }
  return { selected: selected.length, planned: planned.size, changed: patches.filter(sessionRescorePatchChanges).length, skippedNoOfficialScore, skippedIncomplete };
}

/**
 * Applies a rescore plan in chunks of 400 (`runRescoreWrites`) and reports progress as each chunk finishes — safe to re-run, since `buildSessionRescorePlan` is
 * deterministic given the current data (re-applying an already-applied plan just writes the same values again). A failure stops it with a `RescoreApplyError`.
 */
export async function applySessionRescorePlan(patches: SessionRescorePatch[], onProgress?: (done: number, total: number) => void, program: ProgramId = DEFAULT_PROGRAM): Promise<{ written: number }> {
  const sessionWrites = patches.flatMap((p) => p.sessionWrites);
  const entryWrites = patches.flatMap((p) => p.entryWrites);
  const allWrites = [
    ...sessionWrites.map((w) => () => updatePracticeSession(w.sessionId, w.patch, undefined, program)),
    ...entryWrites.map((w) => () => updateEntry(w.entryId, w.patch, {}, program)),
  ];
  return runRescoreWrites(allWrites, onProgress);
}
