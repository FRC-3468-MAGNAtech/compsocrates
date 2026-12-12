// T-093 / T-094: the pure Event Recap model. `RecapFacts` (what one person DID at one event, built by `facts.ts`) goes in, `RecapPart[]`
// comes out: one screen of the story each. A part exists only when the person has facts for it (the action-based rule: no practice sessions at the
// event, no practice screens), never because of a role. No Firebase, no React, no program names (one implementation for both programs: the program
// supplies only form labels and award labels through the facts).
//
// A `RecapPart[]` is plain JSON on purpose: it is also the shape a future "share with named teammates" snapshot would store, so sharing needs
// nothing more from this module (see the vault note "Event Recap Plan", "Sharing design report").

export type RecapPartKind = "event" | "scouting" | "practice" | "form" | "judging" | "awards";

/** "count": a whole number; "percent": 0 to 100; "days": a number of days. The page formats; the model never builds display strings for numbers. */
export type RecapUnit = "count" | "percent" | "days";

export type RecapStat = { id: string; label: string; value: number; unit: RecapUnit };

export type RecapPart = {
  /** Stable: "event", "scouting", "practice", "form:<formId>", "judging", "awards". */
  id: string;
  kind: RecapPartKind;
  title: string;
  /** One plain sentence the screen leads with. */
  headline: string;
  /** Three to five numbers (fewer when the person has fewer facts; never a stat with nothing behind it). */
  stats: RecapStat[];
  /** Names listed under the numbers (award titles, the awards a judge covered). Absent when there are none. */
  items?: string[];
};

export type RecapFacts = {
  /** Assigned at this event (a published match slot, pit or team strategy row), and the match slots they were given there. */
  event: { assigned: boolean; assignedMatches: number; eventsAttendedInSeason: number; /** T-203: the season's events the person was assigned to, by name. */ eventNames?: string[] };
  scouting: {
    entries: number;
    teams: number;
    matches: number;
    /** Entries with a complete alliance accuracy of 100 (rounded). */
    perfectEntries: number;
    /** 0 to 100, over entries that have a complete accuracy; null when none do. */
    meanAccuracy: number | null;
    bestAccuracy: number | null;
    /** The match of the best accuracy ("Q12"), null when there is none. */
    bestMatch: string | null;
  };
  practice: {
    sessions: number;
    /** 0 to 100, over sessions with an accuracy; null when none have one. */
    meanAccuracy: number | null;
    bestAccuracy: number | null;
    perfectSessions: number;
    /** Distinct days with a completed session. */
    activeDays: number;
    longestStreakDays: number;
  };
  /** One row per form the person filled at this event (a non-match-scout form); sorted by entries, then label. */
  forms: { formId: string; label: string; entries: number; teams: number; matches: number }[];
  judging: { cardsWritten: number; cardsEdited: number; /** Labels of the awards those cards are filed under. */ awards: string[] };
  /** Awards won, entered by hand (a later build; empty until then). */
  awards: { title: string }[];
};

export const emptyRecapFacts = (): RecapFacts => ({
  event: { assigned: false, assignedMatches: 0, eventsAttendedInSeason: 0 },
  scouting: { entries: 0, teams: 0, matches: 0, perfectEntries: 0, meanAccuracy: null, bestAccuracy: null, bestMatch: null },
  practice: { sessions: 0, meanAccuracy: null, bestAccuracy: null, perfectSessions: 0, activeDays: 0, longestStreakDays: 0 },
  forms: [],
  judging: { cardsWritten: 0, cardsEdited: 0, awards: [] },
  awards: [],
});

const plural = (n: number, one: string, many: string = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const stat = (id: string, label: string, value: number, unit: RecapUnit = "count"): RecapStat => ({ id, label, value, unit });
/** A stat only when there is a number behind it (null and zero-meaning-nothing are left out by the caller). */
const some = (...stats: (RecapStat | null)[]): RecapStat[] => stats.filter((s): s is RecapStat => s !== null);
const ifValue = (id: string, label: string, value: number | null, unit: RecapUnit = "count"): RecapStat | null => (value === null ? null : stat(id, label, value, unit));
const ifPositive = (id: string, label: string, value: number, unit: RecapUnit = "count"): RecapStat | null => (value > 0 ? stat(id, label, value, unit) : null);

function eventPart(f: RecapFacts["event"]): RecapPart | null {
  if (!f.assigned) return null;
  return {
    id: "event",
    kind: "event",
    // T-203: one recap per game, so the first screen is the season and lists its events.
    title: "Your season",
    headline: f.assignedMatches > 0 ? `You were on the schedule for ${plural(f.assignedMatches, "match", "matches")}.` : "You were part of the team this season.",
    stats: some(ifPositive("assigned-matches", "Matches scheduled", f.assignedMatches), ifPositive("events-attended", "Events this season", f.eventsAttendedInSeason)),
    ...(f.eventNames && f.eventNames.length > 0 ? { items: f.eventNames } : {}),
  };
}

function scoutingPart(f: RecapFacts["scouting"]): RecapPart | null {
  if (f.entries <= 0) return null;
  return {
    id: "scouting",
    kind: "scouting",
    title: "Match scouting",
    headline: `You submitted ${plural(f.entries, "scouting entry", "scouting entries")}${f.teams > 0 ? ` on ${plural(f.teams, "team")}` : ""}.`,
    stats: some(
      stat("entries", "Entries", f.entries),
      ifPositive("teams", "Teams scouted", f.teams),
      ifPositive("matches", "Matches covered", f.matches),
      ifValue("mean-accuracy", "Average accuracy", f.meanAccuracy, "percent"),
      ifPositive("perfect-entries", "Perfect entries", f.perfectEntries),
    ).slice(0, 5),
    ...(f.bestMatch && f.bestAccuracy !== null ? { items: [`Best match: ${f.bestMatch} at ${f.bestAccuracy}%`] } : {}),
  };
}

function practicePart(f: RecapFacts["practice"]): RecapPart | null {
  if (f.sessions <= 0) return null;
  return {
    id: "practice",
    kind: "practice",
    title: "Practice scouting",
    headline: `You finished ${plural(f.sessions, "practice session")} this season.`,
    stats: some(
      stat("sessions", "Sessions", f.sessions),
      ifValue("mean-accuracy", "Average accuracy", f.meanAccuracy, "percent"),
      ifValue("best-accuracy", "Best accuracy", f.bestAccuracy, "percent"),
      ifPositive("perfect-sessions", "Perfect sessions", f.perfectSessions),
      f.activeDays > 1 ? stat("longest-streak", "Longest streak", f.longestStreakDays, "days") : null,
    ),
  };
}

function formParts(rows: RecapFacts["forms"]): RecapPart[] {
  return rows
    .filter((r) => r.entries > 0)
    .map((r) => ({
      id: `form:${r.formId}`,
      kind: "form" as const,
      title: r.label,
      headline: `You filled in ${r.label} ${r.entries === 1 ? "once" : `${r.entries} times`}.`,
      stats: some(stat("entries", "Entries", r.entries), ifPositive("teams", "Teams", r.teams), ifPositive("matches", "Matches", r.matches)),
    }));
}

function judgingPart(f: RecapFacts["judging"]): RecapPart | null {
  if (f.cardsWritten + f.cardsEdited <= 0) return null;
  const awards = [...new Set(f.awards)];
  return {
    id: "judging",
    kind: "judging",
    title: "Judging",
    headline: f.cardsWritten > 0 ? `You wrote ${plural(f.cardsWritten, "Judge Book card")}.` : `You edited ${plural(f.cardsEdited, "Judge Book card")}.`,
    stats: some(ifPositive("cards-written", "Cards written", f.cardsWritten), ifPositive("cards-edited", "Cards edited", f.cardsEdited), ifPositive("awards-covered", "Awards covered", awards.length)),
    ...(awards.length > 0 ? { items: awards } : {}),
  };
}

function awardsPart(rows: RecapFacts["awards"]): RecapPart | null {
  const titles = rows.map((a) => a.title.trim()).filter((t) => t.length > 0);
  if (titles.length === 0) return null;
  return {
    id: "awards",
    kind: "awards",
    title: "Awards",
    headline: titles.length === 1 ? "You earned an award." : `You earned ${titles.length} awards.`,
    stats: [stat("awards", "Awards", titles.length)],
    items: titles,
  };
}

/** The story's parts in screen order: event, scouting, practice, one per form, judging, awards. Empty when the person did nothing recappable. */
export function recapParts(facts: RecapFacts): RecapPart[] {
  return [eventPart(facts.event), scoutingPart(facts.scouting), practicePart(facts.practice), ...formParts(facts.forms), judgingPart(facts.judging), awardsPart(facts.awards)].filter(
    (p): p is RecapPart => p !== null,
  );
}

/** True when there is at least one part to tell. */
export const hasRecap = (parts: readonly RecapPart[]): boolean => parts.length > 0;

/** "42" or "87%" or "4 days". */
export function formatRecapStat(s: Pick<RecapStat, "value" | "unit">): string {
  if (s.unit === "percent") return `${s.value}%`;
  if (s.unit === "days") return s.value === 1 ? "1 day" : `${s.value} days`;
  return String(s.value);
}
