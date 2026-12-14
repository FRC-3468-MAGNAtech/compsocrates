import { canonicalEventKey, seasonOfEventKey, type EventKeyShape } from "@/lib/events/event-key";
import type { FormEntry } from "@/lib/form-entries-model";
import type { JudgeBookCard } from "@/lib/judge-book/model";
import type { PracticeSession } from "@/lib/practice-sessions";
import type { ScoutEntry } from "@/lib/scout-entries";
import { isRecapAvailable } from "@/lib/recap/availability";
import { awardEventKeysForPerson, awardsForPerson, judgeWorkers, type RecapAward, type RecapConfig } from "@/lib/recap/awards";
import { buildRecapFacts } from "@/lib/recap/facts";
import { inJudgingWindow, judgingWindows, type JudgingEvent } from "@/lib/recap/judging";
import { recapParts, type RecapPart } from "@/lib/recap/model";

// T-093, T-203: the recaps a person has. ONE RECAP PER GAME (season), not per event (owner, 2026-12-06): a game's recap covers every event of that game and EVERY
// practice session of it, and opens once that season's Championship has ended (the program config's `championshipEnds`, the same dates Best Scout resets on), or on
// the team's own recap date. Pure: the hook passes what the app already loaded. A recap is NOT stored: this list is "every game the person has facts for", split into
// the ones that are open (the archive) and the ones still running (listed, not opened).
// Owner follow-up (2026-12-08): the team sets each SEASON's end day in Admin Panel > Recap (`recapConfig.seasons`, which wins over the Championship date), and may mark older games
// whose practice counts as prescouting for a season: a session of such a game done between the previous season's end and this season's end moves into this season's recap. A game
// with no end date at all opens once a LATER season has ended (an old game a person practised on is never "still running").

export type RecapListItem = {
  /** The game's season id ("rebuilt"): the story's route segment. */
  gameId: string;
  name: string;
  parts: RecapPart[];
  /** The day the season's Championship ended (`YYYY-MM-DD`), or null when no date is known. */
  dateEnd: string | null;
};
export type PendingRecap = { gameId: string; name: string };

/** A game the program knows: its season id, name and the API season year its events carry. */
export type RecapGame = { id: string; name: string; apiSeason: number };

export type RecapPlanInput = {
  uid: string;
  keyShape: EventKeyShape;
  /** Every game of the program (the scouted ones and the config-only ones), so an event key finds its game through its season year. */
  games: readonly RecapGame[];
  /** The program's Championship end dates by API season (`ProgramConfig.event.championshipEnds`). A game with none never opens on its own. */
  championshipEnds?: readonly { apiSeason: number; date: string }[];
  entries: readonly ScoutEntry[];
  sessions: readonly PracticeSession[];
  /** Every event with a published assignment for the person (any season), as the profile reads them. */
  assignedEventKeys: readonly string[];
  /** Match slots the person was given, by canonical event key. */
  assignedMatchesByKey: ReadonlyMap<string, number>;
  eventName: (key: string) => string;
  /** A recap date set by the caller for a game, or null. Wins over the team's own dates in `recapConfig`. */
  recapDate?: (gameId: string) => string | null;
  /** T-113: the team's manual awards and recap dates (`lib/recap/awards.ts`). Absent: no awards, no dates. */
  recapConfig?: RecapConfig;
  now: Date | number;
  /** T-112: the person's team-wide form entries (read only on the story page; absent on the list, which then shows no form screens). */
  formEntries?: readonly FormEntry[];
  /** The form's display name for a form entry. */
  formLabel?: (entry: FormEntry) => string;
  /** T-112: the team's Judge Book cards and the award names. */
  judgeCards?: readonly JudgeBookCard[];
  awardLabel?: (id: string) => string;
  /** T-112: the team's dated events (any the app knows), which decide what event a Judge Book card belongs to (`lib/recap/judging.ts`). A judge with no other fact still gets a recap from here. */
  judgingEvents?: readonly JudgingEvent[];
  /** T-253: when the person joined (their account's creation, ms); events that ended before it are left out. Absent: nothing is left out. */
  joinedAtMs?: number | null;
};

/**
 * The team's own recap date for a game: a date stored under the game's id, else the LATEST date stored under one of its events (the Awards page sets dates per event; a
 * game recap opens once the last of them has come). Null when there is none.
 */
export function teamRecapDate(config: RecapConfig | undefined, gameId: string, eventKeys: readonly string[]): string | null {
  if (!config) return null;
  // T-253: a separate opening day wins over the season end (which then only bounds prescouting).
  if (config.seasons?.[gameId]?.opens) return config.seasons[gameId].opens ?? null;
  if (config.seasons?.[gameId]?.end) return config.seasons[gameId].end;
  if (config.recapDates[gameId]) return config.recapDates[gameId];
  const dates = eventKeys.map((k) => config.recapDates[k]).filter((d): d is string => !!d);
  return dates.length > 0 ? dates.sort().at(-1)! : null;
}

/** Whether a game's recap is open: on the team's (or caller's) recap date when there is one, else after the season's Championship has ended; never without either. */
export function isGameRecapOpen(input: { recapDate: string | null; championshipEnd: string | null; now: Date | number; laterSeasonEnded?: boolean }): boolean {
  if (input.recapDate) return isRecapAvailable({ event: {}, now: input.now, recapDate: input.recapDate });
  if (!input.championshipEnd) return input.laterSeasonEnded === true;
  return isRecapAvailable({ event: { dateStart: input.championshipEnd, dateEnd: input.championshipEnd }, now: input.now });
}

/** End of a `YYYY-MM-DD` day in local time, in ms. */
const endOfDay = (day: string): number => new Date(`${day}T23:59:59.999`).getTime();

/**
 * Which game's recap a practice session belongs to: a later game that lists the session's game as prescouting, when the session was done inside that game's season (after the
 * previous season's end, up to its own end); otherwise its own game. `endOf` is a game's end day (team date, else Championship), or null.
 */
export function sessionRecapGame(session: Pick<PracticeSession, "seasonId" | "startedAt" | "finishedAt">, games: readonly RecapGame[], config: RecapConfig | undefined, endOf: (game: RecapGame) => string | null): string {
  const seasons = config?.seasons ?? {};
  const at = Date.parse(session.finishedAt ?? session.startedAt);
  for (const game of [...games].sort((a, b) => a.apiSeason - b.apiSeason)) {
    if (!seasons[game.id]?.prescout.includes(session.seasonId)) continue;
    const before = games.filter((g) => g.apiSeason < game.apiSeason).map(endOf).filter((d): d is string => !!d).sort().at(-1);
    const end = endOf(game);
    if ((!before || at > endOfDay(before)) && (!end || at <= endOfDay(end))) return game.id;
  }
  return session.seasonId;
}

export function planRecaps(input: RecapPlanInput): { recaps: RecapListItem[]; pending: PendingRecap[] } {
  const { uid, keyShape } = input;
  const config = input.recapConfig;
  const championshipEndOf = (game: RecapGame) => input.championshipEnds?.find((c) => c.apiSeason === game.apiSeason)?.date ?? null;
  const endOf = (game: RecapGame) => config?.seasons?.[game.id]?.end ?? championshipEndOf(game);
  const nowMs = typeof input.now === "number" ? input.now : input.now.getTime();
  const hasEnded = (game: RecapGame) => {
    const end = endOf(game);
    return !!end && endOfDay(end) < nowMs;
  };
  const gameOfSession = new Map<PracticeSession, string>();
  for (const s of input.sessions) if (s.uid === uid) gameOfSession.set(s, sessionRecapGame(s, input.games, config, endOf));
  const canon = (key: string | null | undefined) => canonicalEventKey(keyShape, key ?? "");
  // Judging windows also date the events (T-253 reads their last day).
  const windows = judgingWindows(input.judgingEvents ?? [], keyShape);
  // T-253: an event that ended before the person joined (their account was created) is left out of their recap. An event with no known date is kept.
  const beforeJoining = (key: string): boolean => {
    const joined = input.joinedAtMs;
    const last = windows.get(key)?.toDay;
    return typeof joined === "number" && joined > 0 && !!last && endOfDay(last) < joined;
  };
  const gameOfKey = (key: string): RecapGame | null => {
    const year = seasonOfEventKey(keyShape, key);
    return year === null ? null : (input.games.find((g) => g.apiSeason === year) ?? null);
  };

  // Each game's candidate events (canonical keys), and the games with practice only.
  const keysByGame = new Map<string, Set<string>>();
  const addKey = (raw: string | null | undefined) => {
    const key = canon(raw);
    const game = key ? gameOfKey(key) : null;
    if (!game || beforeJoining(key)) return;
    const set = keysByGame.get(game.id) ?? new Set<string>();
    set.add(key);
    keysByGame.set(game.id, set);
  };
  for (const e of input.entries) if (e.uid === uid && (e.source === "event" || e.source === "live") && !e.excluded && e.eventCode) addKey(e.eventCode);
  const gameIds = new Set<string>();
  // Practice (T-203 (c)): every session of a game counts in its recap, whatever match it was against.
  // Prescouting: a session of a game the team marked as prescouting for a later season counts there instead (`sessionRecapGame`).
  for (const [, gameId] of gameOfSession) if (input.games.some((g) => g.id === gameId)) gameIds.add(gameId);
  const assigned = [...new Set(input.assignedEventKeys.map(canon))].filter((k) => k !== "");
  for (const key of assigned) addKey(key);
  // Forms (story page only): an event where the person filled a form counts even with no scouting or assignment there.
  for (const f of input.formEntries ?? []) if (f.uid === uid && !f.excluded && f.eventCode) addKey(f.eventCode);
  // Judging: every dated event is a candidate; one with no fact for the person yields nothing.
  const judgeCards = input.judgeCards ?? [];
  if (judgeCards.length > 0) for (const key of windows.keys()) addKey(key);
  // T-113: an award credited to the person (written in by the team, or derived from the Judge Book cards under a Judge Book award) makes its event a candidate too.
  const derivedFor = (a: RecapAward): string[] =>
    a.judgeAwardId && a.eventKey ? judgeWorkers(judgeCards, a.judgeAwardId, (ms) => inJudgingWindow(windows.get(canon(a.eventKey)), ms)) : [];
  if (config) for (const key of awardEventKeysForPerson({ config, uid, derivedFor })) addKey(key);
  for (const id of keysByGame.keys()) gameIds.add(id);

  const recaps: RecapListItem[] = [];
  const pending: PendingRecap[] = [];
  for (const gameId of gameIds) {
    const game = input.games.find((g) => g.id === gameId);
    if (!game) continue;
    const keys = [...(keysByGame.get(gameId) ?? [])];
    const assignedHere = assigned.filter((k) => keys.includes(k));
    const parts = recapParts(
      buildRecapFacts({
        uid,
        eventKey: keys[0] ?? "",
        eventKeys: keys,
        seasonId: gameId,
        sessionInGame: (s) => gameOfSession.get(s) === gameId,
        keyShape,
        entries: input.entries,
        sessions: input.sessions,
        // Forms are read only on the story page (T-112, the read-cost report), so the list passes none; the Judge Book is one document and is always passed.
        formEntries: input.formEntries ?? [],
        judgeCards,
        inJudgingWindow: (ms) => keys.some((k) => inJudgingWindow(windows.get(k), ms)),
        assigned: assignedHere.length > 0,
        assignedMatches: assignedHere.reduce((sum, k) => sum + (input.assignedMatchesByKey.get(k) ?? 0), 0),
        assignedEventKeysInSeason: assignedHere,
        eventNames: assignedHere.map((k) => input.eventName(k)).sort((a, b) => a.localeCompare(b)),
        formLabel: input.formLabel ?? ((e) => e.formType),
        awardLabel: input.awardLabel ?? ((id) => id),
        awards: config ? keys.flatMap((eventKey) => awardsForPerson({ config, uid, eventKey, canon, derivedFor })) : [],
      }),
    );
    if (parts.length === 0) continue;
    const championshipEnd = championshipEndOf(game);
    const recapDate = input.recapDate?.(gameId) ?? teamRecapDate(config, gameId, keys);
    const laterSeasonEnded = input.games.some((g) => g.apiSeason > game.apiSeason && hasEnded(g));
    if (isGameRecapOpen({ recapDate, championshipEnd, now: input.now, laterSeasonEnded })) recaps.push({ gameId, name: game.name, parts, dateEnd: recapDate ?? championshipEnd });
    else pending.push({ gameId, name: game.name });
  }
  recaps.sort((a, b) => (b.dateEnd ?? "").localeCompare(a.dateEnd ?? "") || a.name.localeCompare(b.name));
  pending.sort((a, b) => a.name.localeCompare(b.name));
  return { recaps, pending };
}

/**
 * The recap of one game of the plan, or null (not available yet, or nothing to tell). `segment` is the route segment: a game id, or (an older link to an event's recap)
 * an event key, which opens its game's recap.
 */
export function findRecap(recaps: readonly RecapListItem[], segment: string, keyShape: EventKeyShape, games: readonly RecapGame[]): RecapListItem | null {
  const want = segment.trim().toLowerCase();
  const direct = recaps.find((r) => r.gameId === want);
  if (direct) return direct;
  const year = seasonOfEventKey(keyShape, segment);
  const game = year === null ? null : games.find((g) => g.apiSeason === year);
  return game ? (recaps.find((r) => r.gameId === game.id) ?? null) : null;
}
