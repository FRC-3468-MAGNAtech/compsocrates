/**
 * The FTC match library under `programs/ftc/`: `libraryEvents` and `libraryMatches`. Same conventions as `read.ts` / `write.ts`: every path is built by
 * `lib/firebase/paths.ts` with an explicit program, a failed read is reported and handed to `onError` (never an empty list), and a failed write is
 * reported and rethrown. Pure rules (ids, validation, the import plan, converters) are in `lib/library/ftc-library.ts`.
 *
 * Queries are equality-only (no orderBy, no new index) and never collection-group. A read is TWO queries, because the collection holds the shared
 * API-imported docs (`origin == 'api'`, public competition data) and a team's own hand-made docs (`teamId == <mine>`), and the rules can prove a list query
 * only from its constraints: `origin == 'api'` for the first, `teamId == <mine>` for the second (see the `programs/ftc` block of firestore.rules).
 */
import { deleteField, getDocs, onSnapshot, query, where, writeBatch, type Query, type Unsubscribe, type WriteBatch } from "@/lib/firebase/metered";
import { db } from "@/lib/firebase/client";
import { programCollection, programDoc } from "@/lib/firebase/paths";
import { buildAuditEntry, newAuditLogRef } from "@/lib/audit-log";
import { reportFirestoreError, type FirestoreFailure } from "@/lib/firestore-errors";
import { clearReadFailure, recordReadFailure } from "@/lib/read-failures";
import { createMergedFeed, ftcDocToLibraryEvent, ftcDocsToLibraryMatches, ftcMatchId, generateFtcManualEventCode, planScheduleImport } from "@/lib/ftc/library";
import { LIBRARY_BATCH_SIZE, buildManualMatchDoc, chunk, type CreateEventResult, type ImportSummary, type MatchScores, type LibraryActor, type LibraryEventRef, type LibraryWrite, type ScheduleMatchInput, type UpsertOptions, type UpsertResult } from "@/lib/library/schedule";
import { validateEventForm, type EventFormInput } from "@/lib/library/event-form";
import { handAddedMatchId, validateEventCode } from "@/lib/library/ids";
import { eventCodeCandidates, notInLibraryMessage, type HandAddedResult } from "@/lib/library/hand-added";
import { canonicalYouTubeUrl, parseYouTubeUrl } from "@/lib/library/youtube-url";
import type { EventMatch } from "@/lib/events/types";
import type { LibraryEvent } from "@/lib/library/store";
import type { LibraryMatch } from "@/lib/match-library";

const PROGRAM = "ftc" as const;
const MATCHES = "libraryMatches";
const EVENTS = "libraryEvents";

type Failure = (failure: FirestoreFailure) => void;
type Actor = LibraryActor;

const matchesRef = () => programCollection(db, PROGRAM, MATCHES);
const eventsRef = () => programCollection(db, PROGRAM, EVENTS);

/** The two queries every library read is made of: the shared API docs, and this team's own hand-made docs. */
function twoQueries(base: ReturnType<typeof matchesRef>, teamId: string, filters: [string, string | boolean][]): { q: Query; path: string }[] {
  const eq = filters.map(([field, value]) => where(field, "==", value));
  const label = (extra: string) => `${base.path} where ${[...filters.map(([f, v]) => `${f} == ${String(v)}`), extra].join(", ")}`;
  return [
    { q: query(base, ...eq, where("origin", "==", "api")), path: label("origin == api") },
    { q: query(base, ...eq, where("teamId", "==", teamId)), path: label(`teamId == ${teamId}`) },
  ];
}

function watchMerged<T>(context: string, queries: { q: Query; path: string }[], convert: (rows: { id: string; data: Record<string, unknown> }[]) => T, onData: (value: T) => void, onError: Failure): Unsubscribe {
  const fail = (path: string) => (err: unknown) => {
    const failure = reportFirestoreError(context, err, path);
    recordReadFailure(failure);
    onError(failure);
  };
  const feed = createMergedFeed(
    queries.length,
    (rows) => {
      for (const { path } of queries) clearReadFailure(context, path);
      onData(convert(rows));
    },
    (err) => fail(queries[0].path)(err)
  );
  const stops = queries.map(({ q, path }, i) =>
    onSnapshot(
      q,
      (snap) => feed.update(i, snap.docs.map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }))),
      (err) => {
        reportFirestoreError(context, err, path);
        feed.fail(err);
      }
    )
  );
  return () => stops.forEach((stop) => stop());
}

// --- reads -----------------------------------------------------------------------------------------------

/** The events a team can see: the shared API ones and its own hand-made ones, optionally of one season. */
export function subscribeLibraryEvents(teamId: string, seasonId: string | null, onData: (events: LibraryEvent[]) => void, onError: Failure): Unsubscribe {
  const filters: [string, string][] = seasonId ? [["seasonId", seasonId]] : [];
  return watchMerged("Couldn't load the library events", twoQueries(eventsRef(), teamId, filters), (rows) => rows.map((r) => ftcDocToLibraryEvent(r.id, r.data)), onData, onError);
}

export type LibraryMatchFilter = { eventCode?: string | null; seasonId?: string | null; includeUnpublished: boolean };

/**
 * Library matches of one event, one season, or all (a scout asks for published only: the rules need `published == true` in the query; an admin may
 * include drafts). `unreadable` counts stored docs that could not be identified.
 */
export function subscribeLibraryMatches(teamId: string, filter: LibraryMatchFilter, onData: (matches: LibraryMatch[], unreadable: number) => void, onError: Failure): Unsubscribe {
  const filters: [string, string | boolean][] = [];
  if (filter.eventCode) filters.push(["eventCode", filter.eventCode]);
  if (filter.seasonId) filters.push(["seasonId", filter.seasonId]);
  if (!filter.includeUnpublished) filters.push(["published", true]);
  return watchMerged("Couldn't load the library matches", twoQueries(matchesRef(), teamId, filters), ftcDocsToLibraryMatches, ({ matches, unreadable }) => onData(matches, unreadable), onError);
}

/** The shared official matches of one season, once: the one query a person with no team may make (published and `origin == "api"`), converted like every other read. */
export async function fetchSharedLibraryMatches(seasonId: string): Promise<{ matches: LibraryMatch[]; unreadable: number }> {
  const q = query(matchesRef(), where("seasonId", "==", seasonId), where("published", "==", true), where("origin", "==", "api"));
  try {
    const snap = await getDocs(q);
    return ftcDocsToLibraryMatches(snap.docs.map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> })));
  } catch (err) {
    reportFirestoreError("Couldn't load the library matches", err, `${matchesRef().path} where seasonId == ${seasonId}, published == true, origin == api`);
    throw err;
  }
}

async function readEventMatches(event: Pick<LibraryEvent, "eventCode" | "origin">, teamId: string): Promise<Map<string, Record<string, unknown>>> {
  const base = [where("eventCode", "==", event.eventCode)];
  const q = event.origin === "api" ? query(matchesRef(), ...base, where("origin", "==", "api")) : query(matchesRef(), ...base, where("teamId", "==", teamId));
  try {
    const snap = await getDocs(q);
    return new Map(snap.docs.map((d) => [d.id, d.data() as Record<string, unknown>]));
  } catch (err) {
    reportFirestoreError("Couldn't read the event's matches", err, `${matchesRef().path} where eventCode == ${event.eventCode}`);
    throw err;
  }
}

// --- writing in batches ------------------------------------------------------------------------------------

const audit = (batch: WriteBatch, actor: Actor, target: Record<string, unknown>, before: unknown = null, after: unknown = null) =>
  batch.set(newAuditLogRef(PROGRAM), buildAuditEntry(actor.teamId, actor.uid, actor.name, "edit-match-library", target, before, after));

type Op = { kind: "set"; id: string; data: Record<string, unknown>; merge: boolean } | { kind: "update"; id: string; data: Record<string, unknown> } | { kind: "delete"; id: string };

/** Commits operations on `libraryMatches` in batches of LIBRARY_BATCH_SIZE; the audit entry rides in the first one. Re-running the same ops is harmless. */
async function commitMatchOps(actor: Actor, ops: Op[], auditTarget: Record<string, unknown>, auditAfter: unknown = null, extra?: (batch: WriteBatch) => void): Promise<number> {
  const groups = ops.length === 0 ? [[]] : chunk(ops, LIBRARY_BATCH_SIZE);
  // T-278: every library write carries updatedAt (the library snapshot's change-check). Each caller stamps its own; one that forgets gets this one.
  const stampedAt = new Date().toISOString();
  const stamped = (data: Record<string, unknown>) => ("updatedAt" in data ? data : { ...data, updatedAt: stampedAt });
  for (let i = 0; i < groups.length; i++) {
    const batch = writeBatch(db);
    if (i === 0) {
      extra?.(batch);
      audit(batch, actor, auditTarget, null, auditAfter);
    }
    for (const op of groups[i]) {
      const ref = programDoc(db, PROGRAM, MATCHES, op.id);
      // stamps updatedAt: stamped() adds it when the op lacks it
      if (op.kind === "set") batch.set(ref, stamped(op.data), { merge: op.merge });
      // stamps updatedAt: stamped() adds it when the op lacks it
      else if (op.kind === "update") batch.update(ref, stamped(op.data));
      else batch.delete(ref);
    }
    try {
      await batch.commit();
    } catch (err) {
      reportFirestoreError("Couldn't save the library matches", err, matchesRef().path);
      throw err;
    }
  }
  return groups.length;
}

// --- events -------------------------------------------------------------------------------------------------------

/** Creates a hand-made event owned by the actor's team. Needs no API key. */
export async function createManualEvent(actor: Actor, input: EventFormInput, seasonId: string, existingEvents: readonly LibraryEvent[]): Promise<CreateEventResult> {
  const checked = validateEventForm(input);
  if (!checked.ok) return { ok: false, error: "Fix the highlighted fields.", fieldErrors: checked.errors };
  const taken = new Set(existingEvents.map((e) => e.eventCode));
  const custom = input.code.trim() !== "";
  let code: string;
  if (custom) {
    const result = validateEventCode(input.code, taken);
    if (!result.ok) return { ok: false, error: result.error, fieldErrors: { code: result.error } };
    code = result.code;
  } else {
    code = generateFtcManualEventCode(input.name, taken);
  }
  const now = new Date().toISOString();
  const event: LibraryEvent = { eventCode: code, eventName: input.name.trim(), seasonId, origin: "manual", date: input.date.trim() || null, sourceUrl: input.sourceUrl.trim() || null, defaultVideoUrl: normalizeVideoUrl(input.defaultVideoUrl), createdBy: actor.uid, createdAt: now, updatedAt: now, teamId: actor.teamId };
  const batch = writeBatch(db);
  batch.set(programDoc(db, PROGRAM, EVENTS, code), event);
  audit(batch, actor, { op: "create-event", eventCode: code }, null, { eventName: event.eventName, seasonId });
  try {
    await batch.commit();
  } catch (err) {
    reportFirestoreError("Couldn't create the library event", err, `${eventsRef().path}/${code}`);
    return { ok: false, error: "Couldn't save the event. Check your connection, and that the code isn't already used by another team." };
  }
  return { ok: true, event };
}

/** Deletes a hand-made event that has no matches left (as in the default program: delete its matches first). Imported events cannot be deleted; unpublish them instead. */
export async function deleteManualEvent(actor: Actor, event: LibraryEvent): Promise<void> {
  if (event.origin !== "manual") throw new Error("Only hand-made events can be deleted. Unpublish an imported event instead.");
  const existing = await readEventMatches(event, actor.teamId);
  if (existing.size > 0) throw new Error("Delete this event's matches first.");
  const eventRef = programDoc(db, PROGRAM, EVENTS, event.eventCode);
  const batch = writeBatch(db);
  batch.delete(eventRef);
  audit(batch, actor, { op: "delete-event", eventCode: event.eventCode }, { eventName: event.eventName }, null);
  try {
    await batch.commit();
  } catch (err) {
    reportFirestoreError("Couldn't delete the library event", err, eventRef.path);
    throw err;
  }
}

/** Edits a hand-made event's details; a new name is copied onto the denormalized `eventName` of every match under it (batched). */
export async function updateManualEvent(actor: Actor, event: LibraryEvent, patch: Pick<EventFormInput, "name" | "date" | "sourceUrl" | "defaultVideoUrl">, matchIds: readonly string[]): Promise<void> {
  const now = new Date().toISOString();
  const next = { eventName: patch.name.trim(), date: patch.date.trim() || null, sourceUrl: patch.sourceUrl.trim() || null, defaultVideoUrl: normalizeVideoUrl(patch.defaultVideoUrl), updatedAt: now };
  const eventRef = programDoc(db, PROGRAM, EVENTS, event.eventCode);
  const batch = writeBatch(db);
  batch.update(eventRef, next);
  audit(batch, actor, { op: "edit-event", eventCode: event.eventCode }, { eventName: event.eventName, date: event.date, sourceUrl: event.sourceUrl, defaultVideoUrl: event.defaultVideoUrl }, next);
  try {
    await batch.commit();
  } catch (err) {
    reportFirestoreError("Couldn't save the library event", err, eventRef.path);
    throw err;
  }
  if (next.eventName !== event.eventName) {
    for (const ids of chunk([...matchIds], LIBRARY_BATCH_SIZE)) await commitMatchOps(actor, ids.map((id) => ({ kind: "update" as const, id, data: { eventName: next.eventName, updatedAt: now } })), { op: "rename-event-matches", eventCode: event.eventCode, count: ids.length });
  }
}

function normalizeVideoUrl(value: string): string | null {
  const parsed = parseYouTubeUrl(value);
  return parsed ? canonicalYouTubeUrl(parsed.videoId) : null;
}

/** Sets one YouTube link on many matches; each keeps its own start and end times. */
export function setMatchesVideoLink(actor: Actor, matches: readonly Pick<LibraryMatch, "id" | "video">[], videoId: string): Promise<number> {
  const now = new Date().toISOString();
  const youtubeUrl = canonicalYouTubeUrl(videoId);
  const ops = matches.map((m) => ({ kind: "update" as const, id: m.id, data: { video: { youtubeUrl, startSec: m.video?.startSec ?? null, endSec: m.video?.endSec ?? null }, updatedAt: now } }));
  return commitMatchOps(actor, ops, { op: "set-video", count: matches.length, matchIds: matches.slice(0, 50).map((m) => m.id) }, { youtubeUrl });
}

/** Sets or, with null, removes one match's video. */
export function setMatchVideo(actor: Actor, id: string, video: { youtubeUrl: string; startSec?: number | null; endSec?: number | null } | null): Promise<number> {
  const now = new Date().toISOString();
  return commitMatchOps(actor, [{ kind: "update", id, data: { video: video ? { youtubeUrl: video.youtubeUrl, startSec: video.startSec ?? null, endSec: video.endSec ?? null } : null, updatedAt: now } }], { op: "set-video", count: 1, matchIds: [id] }, video);
}

// --- matches --------------------------------------------------------------------------------------------------------

/** Creates or replaces hand-made matches of one event of the actor's team. A match listed twice keeps the last one. */
export async function upsertManualMatches(actor: Actor, event: LibraryEvent, matches: readonly ScheduleMatchInput[], options: UpsertOptions = { newPublished: false, newNeedsReview: false }): Promise<UpsertResult> {
  const existing = await readEventMatches(event, actor.teamId);
  const byId = new Map<string, ScheduleMatchInput>();
  for (const m of matches) byId.set(ftcMatchId(event.eventCode, m.matchType, m.matchNumber), m);
  const now = new Date().toISOString();
  const ref: LibraryEventRef = { eventCode: event.eventCode, eventName: event.eventName, seasonId: event.seasonId };
  const ops: Op[] = [];
  let created = 0;
  let updated = 0;
  for (const [id, match] of byId) {
    const current = existing.get(id) ?? null;
    ops.push({ kind: "set", id, merge: false, data: buildManualMatchDoc(match, ref, current, actor.teamId, actor.uid, now, options) });
    if (current) updated++;
    else created++;
  }
  await commitMatchOps(actor, ops, { op: "upsert-matches", eventCode: event.eventCode }, { created, updated });
  return { created, updated, ids: [...byId.keys()] };
}
/**
 * T-364: adds (or updates) one match from a hand-entered score under the library event with this code. Under a shared IMPORTED event it is the team's
 * own hand-made doc with its own id (`handAddedMatchId`, owner = the team id): only this team reads it, and an import of the same match never meets it.
 * Under the team's own hand-made event it is an ordinary hand-made match. Published at once (an admin typed it).
 */
export async function addHandScoredMatch(actor: Actor, eventCode: string, match: ScheduleMatchInput): Promise<HandAddedResult> {
  let event: LibraryEvent | null = null;
  try {
    for (const code of eventCodeCandidates(eventCode)) {
      const [shared, own] = await Promise.all([
        getDocs(query(eventsRef(), where("eventCode", "==", code), where("origin", "==", "api"))),
        getDocs(query(eventsRef(), where("eventCode", "==", code), where("teamId", "==", actor.teamId))),
      ]);
      const found = shared.docs[0] ?? own.docs[0];
      if (found) {
        event = ftcDocToLibraryEvent(found.id, found.data() as Record<string, unknown>);
        break;
      }
    }
  } catch (err) {
    reportFirestoreError("Couldn't check the library event", err, `${eventsRef().path} where eventCode == ${eventCode}`);
    throw err;
  }
  if (!event) return { ok: false, message: notInLibraryMessage(eventCode.trim()) };
  const options = { newPublished: true, newNeedsReview: false };
  if (event.origin === "manual") {
    const result = await upsertManualMatches(actor, event, [match], options);
    return { ok: true, id: result.ids[0] ?? "", created: result.created > 0 };
  }
  const id = handAddedMatchId(event.eventCode, match.matchType, match.matchNumber, actor.teamId);
  // the team's own docs of this event (the shared API query would not include it)
  const own = await readEventMatches({ eventCode: event.eventCode, origin: "manual" }, actor.teamId);
  const current = own.get(id) ?? null;
  const now = new Date().toISOString();
  const ref: LibraryEventRef = { eventCode: event.eventCode, eventName: event.eventName, seasonId: event.seasonId };
  await commitMatchOps(actor, [{ kind: "set", id, merge: false, data: buildManualMatchDoc(match, ref, current, actor.teamId, actor.uid, now, options) }], { op: "add-hand-scored-match", eventCode: event.eventCode, matchId: id }, { created: current === null });
  return { ok: true, id, created: current === null };
}

/** Publishes or unpublishes matches. As in CE, either action also clears "needs review" (the admin has looked). */
/** Publishes or unpublishes matches (each match only carries `published`). */
export function setMatchesPublished(actor: Actor, ids: readonly string[], published: boolean): Promise<number> {
  const now = new Date().toISOString();
  return commitMatchOps(actor, ids.map((id) => ({ kind: "update" as const, id, data: { published, needsReview: false, updatedAt: now } })), { op: published ? "publish-matches" : "unpublish-matches", count: ids.length, matchIds: ids.slice(0, 50) }, { published });
}

/**
 * Sets or clears the OFFICIAL score of one match (hand-made or imported: any admin of the team for its own, any FTC admin for a shared one, by the rules).
 * Writes only the score fields (dotted paths) and the two timestamps, so teams, `published` and everything else stay as they were. `null` clears both
 * alliances' scores: a match with no score is "No official score yet", never a score of 0.
 */
export function setMatchScores(actor: Actor, id: string, scores: MatchScores | null): Promise<number> {
  const now = new Date().toISOString();
  const data: Record<string, unknown> = scores
    ? {
        "alliances.red.score": scores.red.score,
        "alliances.red.penaltyPoints": scores.red.penaltyPoints,
        "alliances.blue.score": scores.blue.score,
        "alliances.blue.penaltyPoints": scores.blue.penaltyPoints,
        scoresUpdatedAt: now,
        updatedAt: now,
      }
    : {
        "alliances.red.score": deleteField(),
        "alliances.red.penaltyPoints": deleteField(),
        "alliances.blue.score": deleteField(),
        "alliances.blue.penaltyPoints": deleteField(),
        scoresUpdatedAt: deleteField(),
        updatedAt: now,
      };
  return commitMatchOps(actor, [{ kind: "update", id, data }], { op: scores ? "set-match-scores" : "clear-match-scores", matchId: id }, scores);
}

/** Deletes hand-made matches (the rules refuse to delete an imported one). */
export function deleteManualMatches(actor: Actor, ids: readonly string[]): Promise<number> {
  return commitMatchOps(actor, ids.map((id) => ({ kind: "delete" as const, id })), { op: "delete-matches", count: ids.length, matchIds: ids.slice(0, 50) });
}

// --- the schedule import ------------------------------------------------------------------------------------------------

/**
 * Writes an imported schedule (already fetched server-side) under stable ids, so importing twice updates in place. Creates the event doc (origin api) the
 * first time. A code that belongs to a hand-made event is refused. Batched by 400; safe to re-run after a partial failure.
 */
export async function importSchedule(actor: Actor, args: { event: LibraryEventRef; matches: readonly EventMatch[] }): Promise<ImportSummary> {
  const { event } = args;
  const eventRef = programDoc(db, PROGRAM, EVENTS, event.eventCode);
  // Two queries, not a read of the event doc: a doc that does not exist yet cannot be read under the rules (there is nothing to check them against).
  let eventExists = false;
  try {
    const [shared, own] = await Promise.all([
      getDocs(query(eventsRef(), where("eventCode", "==", event.eventCode), where("origin", "==", "api"))),
      getDocs(query(eventsRef(), where("eventCode", "==", event.eventCode), where("teamId", "==", actor.teamId))),
    ]);
    eventExists = !shared.empty;
    if (!own.empty) throw new Error(`${event.eventCode} is a hand-made event of your team: it can't be imported over.`);
  } catch (err) {
    reportFirestoreError("Couldn't check the library event", err, `${eventsRef().path} where eventCode == ${event.eventCode}`);
    throw err;
  }
  const existing = await readEventMatches({ eventCode: event.eventCode, origin: "api" }, actor.teamId);
  const now = new Date().toISOString();
  const plan = planScheduleImport({ event, matches: args.matches, existing, uid: actor.uid, now });
  const ops: Op[] = plan.writes.map((w: LibraryWrite) => ({ kind: "set", id: w.id, data: w.data, merge: w.merge }));
  let batches: number;
  try {
    batches = await commitMatchOps(actor, ops, { op: "import-event", eventCode: event.eventCode, seasonId: event.seasonId }, { created: plan.created, updated: plan.updated, scored: plan.scored, skippedManual: plan.skippedManual.length, skippedNoTeams: plan.skippedNoTeams }, (batch) => {
      if (eventExists) batch.update(eventRef, { eventName: event.eventName, updatedAt: now });
      else batch.set(eventRef, { eventCode: event.eventCode, eventName: event.eventName, seasonId: event.seasonId, origin: "api", date: null, sourceUrl: null, defaultVideoUrl: null, createdBy: actor.uid, createdAt: now, updatedAt: now });
    });
  } catch (err) {
    if ((err as { code?: string })?.code === "permission-denied") throw new Error(`Permission denied saving ${event.eventCode}. Only admins can import, and a code used by another team's hand-made event can't be imported.`);
    throw err;
  }
  return { eventCode: event.eventCode, eventName: event.eventName, created: plan.created, updated: plan.updated, skippedManual: plan.skippedManual, skippedNoTeams: plan.skippedNoTeams, batches, scored: plan.scored };
}
