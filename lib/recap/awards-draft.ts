import { isRecapDay, RECAP_LIMITS, type RecapAward, type RecapConfig, type RecapSeason } from "@/lib/recap/awards";

// T-113: the editor's working copy of the team's awards and season settings (owner follow-up to T-203: one row per game with its end day and prescouting games; the
// older per-event recap dates are no longer edited, and a save clears them). Pure: the page keeps these in state, `draftToPayload` turns them into the submission the route validates again.

export type AwardDraft = { id: string; title: string; /** "" = no event: a banquet award. */ eventKey: string; /** "" = none. */ judgeAwardId: string; people: string[] };
/** One game's row: its end day ("" = keep the Championship date) and the games whose practice counts as prescouting for it. */
export type SeasonDraft = { end: string; prescout: string[]; /** T-253: "" (or absent) opens the recap with the season end. */ opens?: string };
export type RecapDraft = { awards: AwardDraft[]; seasons: Record<string, SeasonDraft> };
export type RecapPayload = { awards: RecapAward[]; recapDates: Record<string, string>; seasons: Record<string, RecapSeason> };

export const draftFromConfig = (config: RecapConfig): RecapDraft => ({
  awards: config.awards.map((a) => ({ id: a.id, title: a.title, eventKey: a.eventKey ?? "", judgeAwardId: a.judgeAwardId ?? "", people: [...a.people] })),
  seasons: Object.fromEntries(Object.entries(config.seasons).map(([gameId, v]) => [gameId, { end: v.end ?? "", prescout: [...v.prescout], opens: v.opens ?? "" }])),
});

/** A fresh award id (letters, digits, `_` and `-`, at most the route's limit). */
export function newAwardId(now: number = Date.now(), random: () => number = Math.random): string {
  return `a${now.toString(36)}${Math.floor(random() * 36 ** 4).toString(36).padStart(4, "0")}`.slice(0, RECAP_LIMITS.idMax);
}

export const blankAward = (id: string = newAwardId()): AwardDraft => ({ id, title: "", eventKey: "", judgeAwardId: "", people: [] });

/** Add the person when absent, remove them when present. */
export const togglePerson = (people: readonly string[], uid: string): string[] => (people.includes(uid) ? people.filter((p) => p !== uid) : [...people, uid]);

/** What stops a save, in plain words (empty when the draft can be saved). */
export function draftProblems(draft: RecapDraft): string[] {
  const out: string[] = [];
  if (draft.awards.some((a) => a.title.trim() === "")) out.push("Every award needs a title.");
  if (draft.awards.length > RECAP_LIMITS.awardsMax) out.push(`A team can have at most ${RECAP_LIMITS.awardsMax} awards.`);
  if (draft.awards.some((a) => a.people.length > RECAP_LIMITS.peopleMax)) out.push(`An award can name at most ${RECAP_LIMITS.peopleMax} people.`);
  if (Object.values(draft.seasons).some((v) => v.end !== "" && !isRecapDay(v.end))) out.push("A season end must be a real day.");
  if (Object.values(draft.seasons).some((v) => (v.opens ?? "") !== "" && !isRecapDay(v.opens))) out.push("A recap opening must be a real day.");
  if (Object.values(draft.seasons).some((v) => v.prescout.length > RECAP_LIMITS.prescoutMax)) out.push(`A season can count at most ${RECAP_LIMITS.prescoutMax} prescouting games.`);
  return out;
}

/** The submission: a Judge Book tie only with an event, no empty season rows, and no per-event recap dates (replaced by the season ends). */
export function draftToPayload(draft: RecapDraft): RecapPayload {
  const awards = draft.awards.map((a) => ({
    id: a.id,
    title: a.title.trim(),
    eventKey: a.eventKey === "" ? null : a.eventKey,
    judgeAwardId: a.eventKey !== "" && a.judgeAwardId !== "" ? a.judgeAwardId : null,
    people: [...new Set(a.people)],
  }));
  const seasons: Record<string, RecapSeason> = {};
  for (const [gameId, v] of Object.entries(draft.seasons)) {
    const prescout = [...new Set(v.prescout)].filter((g) => g !== gameId);
    const opens = v.opens ?? "";
    if (v.end !== "" || opens !== "" || prescout.length > 0) seasons[gameId] = { end: v.end === "" ? null : v.end, prescout, ...(opens !== "" ? { opens } : {}) };
  }
  return { awards, recapDates: {}, seasons };
}

/** The select options for an event: every event the app knows, plus any event an award already names that the app no longer lists. */
export function eventChoices(known: readonly { key: string; name: string }[], draft: RecapDraft, nameOf: (key: string) => string): { key: string; name: string }[] {
  const out = [...known];
  const seen = new Set(known.map((e) => e.key));
  const extra = draft.awards.map((a) => a.eventKey);
  for (const key of extra) {
    if (key !== "" && !seen.has(key)) {
      seen.add(key);
      out.push({ key, name: nameOf(key) });
    }
  }
  return out;
}

/** Add the game when absent, remove it when present. */
export const toggleGame = (games: readonly string[], gameId: string): string[] => (games.includes(gameId) ? games.filter((g) => g !== gameId) : [...games, gameId]);
