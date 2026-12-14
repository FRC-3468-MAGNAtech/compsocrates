import type { JudgeBookCard } from "@/lib/judge-book/model";

// T-113: manual awards and the team's recap dates. A team's awards are team settings (`teams/{teamId}/recapConfig/main`, the other program: the same under its own prefix), written and read ONLY by
// the server route (`lib/server/recap-config.ts`; no Firestore rule, the catch-all denies clients), the same pattern as the outreach windows. Pure logic: parsing what is stored, strict validation of
// what an editor submits, and who an award is credited to. No Firebase, no React, no program names.
//
// An award is something the TEAM won or a person earned (a Judges' Award, a banquet "Showcase" prize). `people` is the manual list of account ids it is credited to. An award tied to a Judge Book
// award (`judgeAwardId`) and an event (`eventKey`) is credited, when `people` is empty, to everyone who wrote or edited a Judge Book card filed under that award inside that event's judging window
// (the owner's words: "attached to whoever worked on that award in the Judge Book, or, when nobody did, a manual input"). A non-empty `people` replaces that derived list (the manual override).
// An award with no event is a banquet award: it shows on the awards page and in no recap screen.

export type RecapAward = {
  id: string;
  title: string;
  /** Canonical event key, or null for a banquet award with no event. */
  eventKey: string | null;
  /** A Judge Book award id whose workers are credited (needs an event), or null. */
  judgeAwardId: string | null;
  /** Account ids credited by hand. Empty means "derive from the Judge Book" when `judgeAwardId` is set. */
  people: string[];
};

export type RecapConfig = {
  version: number;
  awards: RecapAward[];
  /** A team's own recap date for an event (`YYYY-MM-DD`, by canonical event key): the recap opens that day instead of the event's end date. */
  recapDates: Record<string, string>;
  /**
   * Owner follow-up to T-203: per game (season id), the day the team's season ends (the recap opens that day; null keeps the Championship date) and the older games whose practice
   * sessions count as prescouting for this game (done between the previous season's end and this season's end, they move into this game's recap).
   */
  seasons: Record<string, RecapSeason>;
  updatedAt: number | null;
  updatedBy: string | null;
};

/** `opens` (T-253): the day the recap opens when it is not the season end (after a banquet, say); null opens it with the season end. `end` only bounds prescouting then. */
export type RecapSeason = { end: string | null; prescout: string[]; opens?: string | null };

export const RECAP_LIMITS = { seasonsMax: 40, prescoutMax: 20, awardsMax: 100, titleMax: 80, idMax: 40, peopleMax: 30, personIdMax: 128, datesMax: 40, eventKeyMax: 60, judgeAwardIdMax: 100 } as const;
export const EMPTY_RECAP_CONFIG: RecapConfig = { version: 0, awards: [], recapDates: {}, seasons: {}, updatedAt: null, updatedBy: null };

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const GAME_ID = /^[a-z0-9-]{1,40}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** A real calendar day written as `YYYY-MM-DD` (2026-02-30 is not one). */
export function isRecapDay(v: unknown): v is string {
  if (typeof v !== "string" || !DAY.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** One line, no control characters or angle brackets, trimmed, at most `titleMax` characters. */
export const cleanAwardTitle = (raw: string): string => raw.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, RECAP_LIMITS.titleMax);

const personId = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" && !v.includes("/") && v.trim().length <= RECAP_LIMITS.personIdMax ? v.trim() : null);
const optionalId = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() !== "" && !v.includes("/") && v.trim().length <= max ? v.trim() : null);

function awardOf(raw: unknown, canon: (key: string) => string): RecapAward | null {
  if (!isRecord(raw)) return null;
  const { id, title } = raw;
  if (typeof id !== "string" || !ID.test(id) || typeof title !== "string") return null;
  const clean = cleanAwardTitle(title);
  if (!clean) return null;
  const eventKey = typeof raw.eventKey === "string" && raw.eventKey.trim() ? canon(raw.eventKey.trim()) : "";
  const people = [...new Set((Array.isArray(raw.people) ? raw.people : []).map(personId).filter((p): p is string => p !== null))].slice(0, RECAP_LIMITS.peopleMax);
  const judgeAwardId = optionalId(raw.judgeAwardId, RECAP_LIMITS.judgeAwardIdMax);
  return { id, title: clean, eventKey: eventKey || null, judgeAwardId: eventKey ? judgeAwardId : null, people };
}

/** Lenient reader for the stored document: a bad award or date is dropped, never throws. Awards keep their stored order. */
export function parseRecapConfig(raw: unknown, canon: (key: string) => string = (k) => k): RecapConfig {
  if (!isRecord(raw)) return EMPTY_RECAP_CONFIG;
  const seen = new Set<string>();
  const awards = (Array.isArray(raw.awards) ? raw.awards : [])
    .map((a) => awardOf(a, canon))
    .filter((a): a is RecapAward => a !== null && !seen.has(a.id) && !!seen.add(a.id))
    .slice(0, RECAP_LIMITS.awardsMax);
  const recapDates: Record<string, string> = {};
  if (isRecord(raw.recapDates)) {
    for (const [key, day] of Object.entries(raw.recapDates)) {
      const k = canon(key);
      if (k && isRecapDay(day) && Object.keys(recapDates).length < RECAP_LIMITS.datesMax) recapDates[k] = day;
    }
  }
  const seasons: Record<string, RecapSeason> = {};
  if (isRecord(raw.seasons)) {
    for (const [gameId, v] of Object.entries(raw.seasons)) {
      if (!GAME_ID.test(gameId) || !isRecord(v) || Object.keys(seasons).length >= RECAP_LIMITS.seasonsMax) continue;
      const end = isRecapDay(v.end) ? v.end : null;
      const opens = isRecapDay(v.opens) ? v.opens : null;
      const prescout = [...new Set((Array.isArray(v.prescout) ? v.prescout : []).filter((g): g is string => typeof g === "string" && GAME_ID.test(g) && g !== gameId))].slice(0, RECAP_LIMITS.prescoutMax);
      if (end || opens || prescout.length > 0) seasons[gameId] = { end, prescout, ...(opens ? { opens } : {}) };
    }
  }
  return {
    version: typeof raw.version === "number" && Number.isInteger(raw.version) && raw.version >= 0 ? raw.version : 0,
    awards,
    recapDates,
    seasons,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : null,
    updatedBy: typeof raw.updatedBy === "string" ? raw.updatedBy : null,
  };
}

export type RecapFailure = { ok: false; code: string; error: string };
export type ValidatedRecap = { ok: true; awards: RecapAward[]; recapDates: Record<string, string>; seasons: Record<string, RecapSeason> };

/**
 * Strict validation of the whole submission (the route calls this; nothing is stored that fails it). `canon` puts an event key in the program's canonical form (the route passes
 * `canonicalEventKey` with the program's key shape); a key that canonicalises to nothing is refused. Titles are cleaned, repeated people are merged.
 */
export function validateRecapInput(
  input: { awards?: unknown; recapDates?: unknown; seasons?: unknown },
  canon: (key: string) => string,
  /** The program's game ids (season ids); a season row or prescouting game outside them is refused. Absent: any well-formed id. */
  gameIds?: readonly string[],
): ValidatedRecap | RecapFailure {
  const fail = (code: string, error: string): RecapFailure => ({ ok: false, code, error });
  if (!Array.isArray(input.awards)) return fail("invalid_awards", "The list of awards is not valid.");
  if (input.awards.length > RECAP_LIMITS.awardsMax) return fail("too_many", `At most ${RECAP_LIMITS.awardsMax} awards.`);
  const awards: RecapAward[] = [];
  const ids = new Set<string>();
  for (const [i, raw] of input.awards.entries()) {
    const label = `Award ${i + 1}`;
    if (!isRecord(raw)) return fail("invalid_awards", `${label} is not valid.`);
    if (typeof raw.id !== "string" || !ID.test(raw.id)) return fail("invalid_id", `${label} has no valid id.`);
    if (ids.has(raw.id)) return fail("duplicate_id", `${label} repeats another award.`);
    ids.add(raw.id);
    const title = typeof raw.title === "string" ? cleanAwardTitle(raw.title) : "";
    if (!title) return fail("invalid_title", `${label} needs a title.`);
    let eventKey: string | null = null;
    if (raw.eventKey !== undefined && raw.eventKey !== null && raw.eventKey !== "") {
      if (typeof raw.eventKey !== "string" || raw.eventKey.length > RECAP_LIMITS.eventKeyMax) return fail("invalid_event", `${title}: the event is not valid.`);
      eventKey = canon(raw.eventKey.trim()) || null;
      if (!eventKey) return fail("invalid_event", `${title}: the event is not valid.`);
    }
    let judgeAwardId: string | null = null;
    if (raw.judgeAwardId !== undefined && raw.judgeAwardId !== null && raw.judgeAwardId !== "") {
      judgeAwardId = optionalId(raw.judgeAwardId, RECAP_LIMITS.judgeAwardIdMax);
      if (!judgeAwardId) return fail("invalid_judge_award", `${title}: the Judge Book award is not valid.`);
      if (!eventKey) return fail("judge_award_needs_event", `${title}: an award tied to a Judge Book award needs an event.`);
    }
    const peopleRaw = raw.people === undefined || raw.people === null ? [] : raw.people;
    if (!Array.isArray(peopleRaw)) return fail("invalid_people", `${title}: the list of people is not valid.`);
    const people: string[] = [];
    for (const p of peopleRaw) {
      const id = personId(p);
      if (!id) return fail("invalid_people", `${title}: the list of people is not valid.`);
      if (!people.includes(id)) people.push(id);
    }
    if (people.length > RECAP_LIMITS.peopleMax) return fail("too_many_people", `${title}: at most ${RECAP_LIMITS.peopleMax} people.`);
    awards.push({ id: raw.id, title, eventKey, judgeAwardId, people });
  }

  const recapDates: Record<string, string> = {};
  if (input.recapDates !== undefined && input.recapDates !== null) {
    if (!isRecord(input.recapDates)) return fail("invalid_dates", "The recap dates are not valid.");
    const entries = Object.entries(input.recapDates);
    if (entries.length > RECAP_LIMITS.datesMax) return fail("too_many_dates", `At most ${RECAP_LIMITS.datesMax} recap dates.`);
    for (const [key, day] of entries) {
      const k = key.length <= RECAP_LIMITS.eventKeyMax ? canon(key.trim()) : "";
      if (!k) return fail("invalid_event", "A recap date names an event that is not valid.");
      if (!isRecapDay(day)) return fail("invalid_date", "Pick a real day for each recap date.");
      recapDates[k] = day;
    }
  }
  const seasons: Record<string, RecapSeason> = {};
  const knownGame = (g: unknown): g is string => typeof g === "string" && GAME_ID.test(g) && (!gameIds || gameIds.includes(g));
  if (input.seasons !== undefined && input.seasons !== null) {
    if (!isRecord(input.seasons)) return fail("invalid_seasons", "The seasons are not valid.");
    const entries = Object.entries(input.seasons);
    if (entries.length > RECAP_LIMITS.seasonsMax) return fail("too_many_seasons", `At most ${RECAP_LIMITS.seasonsMax} seasons.`);
    for (const [gameId, v] of entries) {
      if (!knownGame(gameId) || !isRecord(v)) return fail("invalid_season", "A season is not one of the program's games.");
      let end: string | null = null;
      if (v.end !== undefined && v.end !== null && v.end !== "") {
        if (!isRecapDay(v.end)) return fail("invalid_date", "Pick a real day for each season end.");
        end = v.end;
      }
      let opens: string | null = null;
      if (v.opens !== undefined && v.opens !== null && v.opens !== "") {
        if (!isRecapDay(v.opens)) return fail("invalid_date", "Pick a real day for each recap opening.");
        opens = v.opens;
      }
      const raw = v.prescout === undefined || v.prescout === null ? [] : v.prescout;
      if (!Array.isArray(raw)) return fail("invalid_prescout", "The prescouting games are not valid.");
      const prescout: string[] = [];
      for (const g of raw) {
        if (!knownGame(g) || g === gameId) return fail("invalid_prescout", "A prescouting game is not one of the program's other games.");
        if (!prescout.includes(g)) prescout.push(g);
      }
      if (prescout.length > RECAP_LIMITS.prescoutMax) return fail("too_many_prescout", `At most ${RECAP_LIMITS.prescoutMax} prescouting games per season.`);
      if (end || opens || prescout.length > 0) seasons[gameId] = { end, prescout, ...(opens ? { opens } : {}) };
    }
  }
  return { ok: true, awards, recapDates, seasons };
}

/**
 * Who worked on a Judge Book award at an event: the writers and the editors (an edit that is not the card's creation) of the cards filed under it whose time falls in the
 * event's judging window (`inWindow`, from `lib/recap/judging.ts`). Account ids, in first-seen order.
 */
export function judgeWorkers(cards: readonly Pick<JudgeBookCard, "awards" | "createdByUid" | "updatedByUid" | "createdAt" | "updatedAt">[], judgeAwardId: string, inWindow: (ms: number) => boolean): string[] {
  const out: string[] = [];
  const add = (uid: string | null | undefined) => {
    if (uid && !out.includes(uid)) out.push(uid);
  };
  for (const c of cards) {
    if (!c.awards.includes(judgeAwardId)) continue;
    if (inWindow(c.createdAt)) add(c.createdByUid);
    if (c.updatedAt !== c.createdAt && inWindow(c.updatedAt)) add(c.updatedByUid);
  }
  return out;
}

/** Everyone an award is credited to: the manual list when it has anyone, else the people who worked on its Judge Book award at its event. */
export function creditedPeople(award: RecapAward, derived: readonly string[]): string[] {
  return award.people.length > 0 ? [...award.people] : [...new Set(derived)];
}

/**
 * The awards a person is credited with at one event, as the facts builder takes them. `derivedFor` returns the Judge Book workers of an award (the caller closes over the cards and the
 * event's judging window). An award with no event never appears here.
 */
export function awardsForPerson(input: { config: RecapConfig; uid: string; eventKey: string; canon: (key: string) => string; derivedFor: (award: RecapAward) => readonly string[] }): { title: string }[] {
  const { config, uid, eventKey, canon, derivedFor } = input;
  return config.awards
    .filter((a) => a.eventKey !== null && canon(a.eventKey) === eventKey && creditedPeople(a, a.judgeAwardId ? derivedFor(a) : []).includes(uid))
    .map((a) => ({ title: a.title }));
}

/** The events (canonical keys) in which a person is credited with any award: they get a recap there even with no other fact. */
export function awardEventKeysForPerson(input: { config: RecapConfig; uid: string; derivedFor: (award: RecapAward) => readonly string[] }): string[] {
  const { config, uid, derivedFor } = input;
  const keys = new Set<string>();
  for (const a of config.awards) {
    if (a.eventKey === null) continue;
    if (creditedPeople(a, a.judgeAwardId ? derivedFor(a) : []).includes(uid)) keys.add(a.eventKey);
  }
  return [...keys];
}
