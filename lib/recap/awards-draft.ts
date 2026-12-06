import { isRecapDay, RECAP_LIMITS, type RecapAward, type RecapConfig } from "@/lib/recap/awards";

// T-113: the editor's working copy of the team's awards and recap dates. Pure: the page keeps these in state, `draftToPayload` turns them into the submission the route validates again.

export type AwardDraft = { id: string; title: string; /** "" = no event: a banquet award. */ eventKey: string; /** "" = none. */ judgeAwardId: string; people: string[] };
export type DateDraft = { eventKey: string; date: string };
export type RecapDraft = { awards: AwardDraft[]; dates: DateDraft[] };

export const draftFromConfig = (config: RecapConfig): RecapDraft => ({
  awards: config.awards.map((a) => ({ id: a.id, title: a.title, eventKey: a.eventKey ?? "", judgeAwardId: a.judgeAwardId ?? "", people: [...a.people] })),
  dates: Object.entries(config.recapDates).map(([eventKey, date]) => ({ eventKey, date })),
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
  if (draft.dates.some((d) => (d.eventKey === "") !== (d.date === ""))) out.push("Pick both an event and a day for each recap date, or remove the row.");
  if (draft.dates.some((d) => d.date !== "" && !isRecapDay(d.date))) out.push("A recap date must be a real day.");
  return out;
}

/** The submission: a Judge Book tie only with an event, no empty rows, one date per event (the last wins). */
export function draftToPayload(draft: RecapDraft): { awards: RecapAward[]; recapDates: Record<string, string> } {
  const awards = draft.awards.map((a) => ({
    id: a.id,
    title: a.title.trim(),
    eventKey: a.eventKey === "" ? null : a.eventKey,
    judgeAwardId: a.eventKey !== "" && a.judgeAwardId !== "" ? a.judgeAwardId : null,
    people: [...new Set(a.people)],
  }));
  const recapDates: Record<string, string> = {};
  for (const d of draft.dates) if (d.eventKey !== "" && d.date !== "") recapDates[d.eventKey] = d.date;
  return { awards, recapDates };
}

/** The select options for an event: every event the app knows, plus any event an award or date already names that the app no longer lists. */
export function eventChoices(known: readonly { key: string; name: string }[], draft: RecapDraft, nameOf: (key: string) => string): { key: string; name: string }[] {
  const out = [...known];
  const seen = new Set(known.map((e) => e.key));
  const extra = [...draft.awards.map((a) => a.eventKey), ...draft.dates.map((d) => d.eventKey)];
  for (const key of extra) {
    if (key !== "" && !seen.has(key)) {
      seen.add(key);
      out.push({ key, name: nameOf(key) });
    }
  }
  return out;
}
