import { describe, expect, it } from "vitest";
import type { FormEntry } from "@/lib/form-entries-model";
import type { JudgeBookCard } from "@/lib/judge-book/model";
import type { PracticeSession } from "@/lib/practice-sessions";
import type { ScoutEntry } from "@/lib/scout-entries";
import { EMPTY_RECAP_CONFIG, type RecapAward, type RecapConfig } from "@/lib/recap/awards";
import { isRecapAvailable, parseRecapDate } from "@/lib/recap/availability";
import { buildRecapFacts, type RecapFactsInput } from "@/lib/recap/facts";
import { emptyRecapFacts, formatRecapStat, hasRecap, recapParts, type RecapFacts } from "@/lib/recap/model";

const ME = "u-me";
const OTHER = "u-other";
const EVENT = "2026miket";

const entry = (over: Partial<ScoutEntry> & { acc?: number | null }): ScoutEntry => {
  const { acc, ...rest } = over;
  return {
    id: "e",
    teamId: "t",
    uid: ME,
    source: "event",
    eventCode: EVENT,
    matchType: "Qualification",
    matchNumber: 1,
    teamNumber: 254,
    excluded: false,
    accuracy: acc === undefined || acc === null ? null : { status: "complete", value: acc, scoutedTotal: null, penaltyPoints: null, officialScore: null },
    ...rest,
  } as unknown as ScoutEntry;
};

const session = (over: Partial<PracticeSession>): PracticeSession =>
  ({ id: "s", uid: ME, kind: "solo", status: "completed", mode: "trial", excluded: false, eventCode: EVENT, accuracy: 80, startedAt: "2026-03-01T15:00:00", finishedAt: "2026-03-01T15:10:00", ...over }) as unknown as PracticeSession;

const formEntry = (over: Partial<FormEntry>): FormEntry =>
  ({ id: "f", uid: ME, formId: "pit", formType: "pit-scout", eventCode: EVENT, excluded: false, teamNumber: 254, matchKey: null, ...over }) as unknown as FormEntry;

const card = (over: Partial<JudgeBookCard>): JudgeBookCard =>
  ({ id: "c", createdByUid: OTHER, updatedByUid: OTHER, createdAt: 1000, updatedAt: 1000, awards: [], ...over }) as unknown as JudgeBookCard;

const base = (over: Partial<RecapFactsInput> = {}): RecapFactsInput => ({
  uid: ME,
  eventKey: EVENT,
  keyShape: "tba",
  entries: [],
  formEntries: [],
  sessions: [],
  judgeCards: [],
  assignedMatches: 0,
  assigned: false,
  assignedEventKeysInSeason: [],
  formLabel: (e) => (e.formId === "pit" ? "Pit Scout" : e.formId === "drive" ? "Drive Reflection" : e.formId),
  awardLabel: (id) => id.toUpperCase(),
  ...over,
});

describe("recapParts: the action-based rule", () => {
  it("is empty for a person with no facts", () => {
    expect(recapParts(emptyRecapFacts())).toEqual([]);
    expect(hasRecap(recapParts(emptyRecapFacts()))).toBe(false);
  });

  it("gives a judge who also practice scouted both sets of screens (T-094)", () => {
    const facts: RecapFacts = {
      ...emptyRecapFacts(),
      judging: { cardsWritten: 3, cardsEdited: 1, awards: ["Impact", "Impact", "Innovate"] },
      practice: { sessions: 4, meanAccuracy: 82, bestAccuracy: 96, perfectSessions: 0, activeDays: 3, longestStreakDays: 2 },
    };
    const parts = recapParts(facts);
    expect(parts.map((p) => p.id)).toEqual(["practice", "judging"]);
    expect(parts[1].items).toEqual(["Impact", "Innovate"]);
    expect(parts[1].stats.map((s) => s.id)).toEqual(["cards-written", "cards-edited", "awards-covered"]);
  });

  it("orders event, scouting, practice, one screen per form, judging, awards", () => {
    const facts: RecapFacts = {
      event: { assigned: true, assignedMatches: 12, eventsAttendedInSeason: 2 },
      scouting: { entries: 10, teams: 8, matches: 10, perfectEntries: 1, meanAccuracy: 90, bestAccuracy: 100, bestMatch: "Q4" },
      practice: { sessions: 1, meanAccuracy: 70, bestAccuracy: 70, perfectSessions: 0, activeDays: 1, longestStreakDays: 1 },
      forms: [
        { formId: "pit", label: "Pit Scout", entries: 5, teams: 5, matches: 0 },
        { formId: "drive", label: "Drive Reflection", entries: 1, teams: 1, matches: 1 },
      ],
      judging: { cardsWritten: 1, cardsEdited: 0, awards: [] },
      awards: [{ title: "Team Spirit" }],
    };
    expect(recapParts(facts).map((p) => p.id)).toEqual(["event", "scouting", "practice", "form:pit", "form:drive", "judging", "awards"]);
  });

  it("never emits a stat with nothing behind it and caps scouting at five stats", () => {
    const parts = recapParts({ ...emptyRecapFacts(), scouting: { entries: 3, teams: 0, matches: 0, perfectEntries: 0, meanAccuracy: null, bestAccuracy: null, bestMatch: null } });
    expect(parts[0].stats.map((s) => s.id)).toEqual(["entries"]);
    expect(parts[0].items).toBeUndefined();
    const full = recapParts({ ...emptyRecapFacts(), scouting: { entries: 9, teams: 5, matches: 9, perfectEntries: 2, meanAccuracy: 88, bestAccuracy: 100, bestMatch: "Q2" } });
    expect(full[0].stats).toHaveLength(5);
    expect(full[0].items).toEqual(["Best match: Q2 at 100%"]);
  });

  it("shows a streak only when practice spanned more than one day, and singular wording for one", () => {
    const one = recapParts({ ...emptyRecapFacts(), practice: { sessions: 1, meanAccuracy: null, bestAccuracy: null, perfectSessions: 0, activeDays: 1, longestStreakDays: 1 } });
    expect(one[0].headline).toBe("You finished 1 practice session this season.");
    expect(one[0].stats.map((s) => s.id)).toEqual(["sessions"]);
  });

  it("drops blank manual award titles and says award or awards", () => {
    expect(recapParts({ ...emptyRecapFacts(), awards: [{ title: "  " }] })).toEqual([]);
    expect(recapParts({ ...emptyRecapFacts(), awards: [{ title: "Impact" }] })[0].headline).toBe("You earned an award.");
    expect(recapParts({ ...emptyRecapFacts(), awards: [{ title: "Impact" }, { title: "Spirit" }] })[0].headline).toBe("You earned 2 awards.");
  });

  it("is plain JSON (the shape a share snapshot would store)", () => {
    const parts = recapParts({ ...emptyRecapFacts(), scouting: { entries: 2, teams: 2, matches: 2, perfectEntries: 0, meanAccuracy: 50, bestAccuracy: 60, bestMatch: "Q1" } });
    expect(JSON.parse(JSON.stringify(parts))).toEqual(parts);
  });

  it("formats stats", () => {
    expect(formatRecapStat({ value: 87, unit: "percent" })).toBe("87%");
    expect(formatRecapStat({ value: 1, unit: "days" })).toBe("1 day");
    expect(formatRecapStat({ value: 4, unit: "days" })).toBe("4 days");
    expect(formatRecapStat({ value: 12, unit: "count" })).toBe("12");
  });
});

describe("buildRecapFacts", () => {
  it("counts only this person's real, non-excluded entries at this event", () => {
    const facts = buildRecapFacts(
      base({
        entries: [
          entry({ id: "1", matchNumber: 1, teamNumber: 1, acc: 1 }),
          entry({ id: "2", matchNumber: 2, teamNumber: 2, acc: 0.8 }),
          entry({ id: "3", matchNumber: 2, teamNumber: 2, acc: null }),
          entry({ id: "x1", uid: OTHER }),
          entry({ id: "x2", source: "practice" }),
          entry({ id: "x3", excluded: true }),
          entry({ id: "x4", eventCode: "2026other" }),
          entry({ id: "live", source: "live", matchNumber: 3, teamNumber: 3, acc: 0.6 }),
        ],
      }),
    );
    expect(facts.scouting).toEqual({ entries: 4, teams: 3, matches: 3, perfectEntries: 1, meanAccuracy: 80, bestAccuracy: 100, bestMatch: "Q1" });
  });

  it("matches an event key through the canonicalizer (letter case)", () => {
    const facts = buildRecapFacts(base({ entries: [entry({ eventCode: "2026MIKET" })] }));
    expect(facts.scouting.entries).toBe(1);
  });

  it("labels the best match with the match type's letter", () => {
    const facts = buildRecapFacts(base({ entries: [entry({ matchType: "Playoff", matchNumber: 7, acc: 0.9 })] }));
    expect(facts.scouting.bestMatch).toBe("F7");
  });

  it("builds practice from completed solo Trial and Competitive sessions at this event", () => {
    const facts = buildRecapFacts(
      base({
        sessions: [
          session({ id: "a", accuracy: 100, finishedAt: "2026-03-01T15:00:00" }),
          session({ id: "b", accuracy: 60, mode: "competitive", finishedAt: "2026-03-02T15:00:00" }),
          session({ id: "c", accuracy: 70, finishedAt: "2026-03-05T15:00:00" }),
          session({ id: "x1", status: "in-progress" }),
          session({ id: "x2", kind: "live" }),
          session({ id: "x3", mode: null }),
          session({ id: "x4", excluded: true }),
          session({ id: "x5", eventCode: null }),
          session({ id: "x6", eventCode: "2026other" }),
          session({ id: "x7", uid: OTHER }),
        ],
      }),
    );
    expect(facts.practice).toEqual({ sessions: 3, meanAccuracy: 77, bestAccuracy: 100, perfectSessions: 1, activeDays: 3, longestStreakDays: 2 });
  });

  it("gives one row per form the person filled, so two forms give two screens", () => {
    const facts = buildRecapFacts(
      base({
        formEntries: [
          formEntry({ id: "1", teamNumber: 10 }),
          formEntry({ id: "2", teamNumber: 11 }),
          formEntry({ id: "3", teamNumber: 11 }),
          formEntry({ id: "4", formId: "drive", teamNumber: 254, matchKey: "Q3" }),
          formEntry({ id: "x1", uid: OTHER }),
          formEntry({ id: "x2", excluded: true }),
          formEntry({ id: "x3", eventCode: "2026other" }),
        ],
      }),
    );
    expect(facts.forms).toEqual([
      { formId: "pit", label: "Pit Scout", entries: 3, teams: 2, matches: 0 },
      { formId: "drive", label: "Drive Reflection", entries: 1, teams: 1, matches: 1 },
    ]);
    expect(recapParts(facts).map((p) => p.id)).toEqual(["form:pit", "form:drive"]);
  });

  it("counts cards written, and cards edited only when the edit is not the creation, inside the window", () => {
    const cards = [
      card({ id: "w", createdByUid: ME, updatedByUid: ME, createdAt: 2000, updatedAt: 2000, awards: ["impact"] }),
      card({ id: "w-then-edited", createdByUid: ME, updatedByUid: ME, createdAt: 2100, updatedAt: 2500, awards: ["innovate"] }),
      card({ id: "e", createdByUid: OTHER, updatedByUid: ME, createdAt: 1000, updatedAt: 2600, awards: ["impact"] }),
      card({ id: "old", createdByUid: ME, updatedByUid: ME, createdAt: 10, updatedAt: 10, awards: ["x"] }),
      card({ id: "later", createdByUid: ME, updatedByUid: ME, createdAt: 9000, updatedAt: 9000, awards: ["y"] }),
      card({ id: "theirs" }),
    ];
    const facts = buildRecapFacts(base({ judgeCards: cards, judgingWindow: { fromMs: 1500, toMs: 3000 } }));
    expect(facts.judging.cardsWritten).toBe(2);
    expect(facts.judging.cardsEdited).toBe(1);
    expect(facts.judging.awards.sort()).toEqual(["IMPACT", "INNOVATE"]);
  });

  it("with no window counts every card by the person", () => {
    const facts = buildRecapFacts(base({ judgeCards: [card({ createdByUid: ME, createdAt: 5, updatedAt: 5 })] }));
    expect(facts.judging.cardsWritten).toBe(1);
  });

  it("reads the event facts and the attended-event count through the canonicalizer", () => {
    const facts = buildRecapFacts(base({ assigned: true, assignedMatches: 6, assignedEventKeysInSeason: ["2026miket", "2026MIKET", "2026mimid"] }));
    expect(facts.event).toEqual({ assigned: true, assignedMatches: 6, eventsAttendedInSeason: 2 });
  });

  it("works with the season-code key shape (the second key shape) through the same code path", () => {
    const facts = buildRecapFacts(base({ keyShape: "season-code", eventKey: "2026-USMIDET", entries: [entry({ eventCode: "2026-USMIDET" })] }));
    expect(facts.scouting.entries).toBe(1);
  });

  it("an end-to-end judge and practice scout gets both sets of parts and nothing else", () => {
    const facts = buildRecapFacts(
      base({
        sessions: [session({})],
        judgeCards: [card({ createdByUid: ME, createdAt: 5, updatedAt: 5, awards: ["impact"] })],
      }),
    );
    expect(recapParts(facts).map((p) => p.id)).toEqual(["practice", "judging"]);
  });
});

describe("isRecapAvailable", () => {
  const event = { dateStart: "2026-03-05", dateEnd: "2026-03-07", timezone: "America/Detroit" };
  const at = (iso: string) => new Date(iso);

  it("opens the day after the end date in the event's own time zone", () => {
    // 2026-03-07 23:30 in Detroit (EST, UTC-5) is 2026-03-08 04:30 UTC: still the last day.
    expect(isRecapAvailable({ event, now: at("2026-03-08T04:30:00Z") })).toBe(false);
    expect(isRecapAvailable({ event, now: at("2026-03-08T05:30:00Z") })).toBe(true);
  });

  it("is closed before and during the event", () => {
    expect(isRecapAvailable({ event, now: at("2026-03-01T12:00:00Z") })).toBe(false);
    expect(isRecapAvailable({ event, now: at("2026-03-06T12:00:00Z") })).toBe(false);
  });

  it("never opens on its own for an event with no end date, even from an earlier season", () => {
    expect(isRecapAvailable({ event: { dateStart: "", dateEnd: "" }, now: at("2030-01-01T00:00:00Z") })).toBe(false);
    expect(isRecapAvailable({ event: {}, now: at("2030-01-01T00:00:00Z") })).toBe(false);
  });

  it("opens an undated event on the admin's recap date", () => {
    expect(isRecapAvailable({ event: { timezone: "America/Detroit" }, now: at("2026-04-09T12:00:00Z"), recapDate: "2026-04-10" })).toBe(false);
    expect(isRecapAvailable({ event: { timezone: "America/Detroit" }, now: at("2026-04-10T12:00:00Z"), recapDate: "2026-04-10" })).toBe(true);
  });

  it("lets a team's recap date replace the end date (earlier or later)", () => {
    expect(isRecapAvailable({ event, now: at("2026-03-06T12:00:00Z"), recapDate: "2026-03-06" })).toBe(true);
    expect(isRecapAvailable({ event, now: at("2026-03-20T12:00:00Z"), recapDate: "2026-03-25" })).toBe(false);
  });

  it("ignores a malformed recap date", () => {
    expect(parseRecapDate("next week")).toBeNull();
    expect(parseRecapDate(" 2026-03-06 ")).toBe("2026-03-06");
    expect(isRecapAvailable({ event, now: at("2026-03-20T12:00:00Z"), recapDate: "soon" })).toBe(true);
  });
});

import { findRecap, isGameRecapOpen, planRecaps, teamRecapDate, type RecapGame, type RecapPlanInput } from "@/lib/recap/plan";

// T-203: one recap per game. REEFSCAPE is 2025, REBUILT 2026, BIOCORE 2027 (no Championship date yet). Einstein: 2025-04-19 and 2026-05-02.
const GAMES: RecapGame[] = [
  { id: "reefscape", name: "REEFSCAPE", apiSeason: 2025 },
  { id: "rebuilt", name: "REBUILT", apiSeason: 2026 },
  { id: "biocore", name: "BIOCORE", apiSeason: 2027 },
];
const ENDS = [
  { apiSeason: 2025, date: "2025-04-19" },
  { apiSeason: 2026, date: "2026-05-02" },
];
const NOW = new Date("2026-06-01T12:00:00Z");
const planWith = (over: Partial<RecapPlanInput> = {}) =>
  planRecaps({
    uid: ME,
    keyShape: "tba",
    games: GAMES,
    championshipEnds: ENDS,
    entries: [],
    sessions: [],
    assignedEventKeys: [],
    assignedMatchesByKey: new Map(),
    eventName: (k) => `Name ${k}`,
    now: NOW,
    ...over,
  });

describe("planRecaps: one recap per game (T-203)", () => {
  it("rolls every event of a game into one recap, newest season first, and holds back a game whose Championship has not ended", () => {
    const out = planWith({
      entries: [entry({ eventCode: "2026miket" }), entry({ id: "2", eventCode: "2026mimid" }), entry({ id: "3", eventCode: "2025miket" }), entry({ id: "4", eventCode: "2027miket" })],
    });
    expect(out.recaps.map((r) => [r.gameId, r.name, r.dateEnd])).toEqual([
      ["rebuilt", "REBUILT", "2026-05-02"],
      ["reefscape", "REEFSCAPE", "2025-04-19"],
    ]);
    expect(out.recaps[0].parts.find((p) => p.id === "scouting")?.stats.find((s) => s.id === "entries")?.value).toBe(2);
    expect(out.pending).toEqual([{ gameId: "biocore", name: "BIOCORE" }]);
  });

  it("opens the day after the Championship, not on it", () => {
    const on = planWith({ entries: [entry({})], now: new Date("2026-05-02T12:00:00Z") });
    expect(on.recaps).toEqual([]);
    expect(planWith({ entries: [entry({})], now: new Date("2026-05-04T12:00:00Z") }).recaps.map((r) => r.gameId)).toEqual(["rebuilt"]);
  });

  it("counts every practice session of the game, whatever match it was against (T-203 (c))", () => {
    const out = planWith({
      sessions: [session({ id: "a", seasonId: "rebuilt", eventCode: null }), session({ id: "b", seasonId: "rebuilt", eventCode: "2026other" }), session({ id: "c", seasonId: "reefscape" })],
    });
    const rebuilt = out.recaps.find((r) => r.gameId === "rebuilt");
    expect(rebuilt?.parts.find((p) => p.id === "practice")?.stats.find((s) => s.id === "sessions")?.value).toBe(2);
    expect(rebuilt?.parts.find((p) => p.id === "practice")?.headline).toBe("You finished 2 practice sessions this season.");
    expect(out.recaps.map((r) => r.gameId)).toEqual(["rebuilt", "reefscape"]);
  });

  it("skips entries with nothing to tell or no game (practice entries, a key with no season)", () => {
    const out = planWith({ entries: [entry({ source: "practice" }), entry({ id: "u", eventCode: "app-testing" })] });
    expect(out).toEqual({ recaps: [], pending: [] });
  });

  it("the first screen is the season: matches scheduled across its events, events attended, and their names", () => {
    const out = planWith({
      assignedEventKeys: ["2026miket", "2026mimid", "2025oldie"],
      assignedMatchesByKey: new Map([["2026miket", 9], ["2026mimid", 3]]),
    });
    const rebuilt = out.recaps.find((r) => r.gameId === "rebuilt");
    expect(rebuilt?.parts[0]).toMatchObject({ id: "event", title: "Your season", headline: "You were on the schedule for 12 matches.", items: ["Name 2026miket", "Name 2026mimid"] });
    expect(rebuilt?.parts[0].stats.map((s) => [s.id, s.value])).toEqual([["assigned-matches", 12], ["events-attended", 2]]);
  });

  it("finds a recap by its game id, or by an older link to one of the game's events", () => {
    const out = planWith({ entries: [entry({})] });
    expect(findRecap(out.recaps, "rebuilt", "tba", GAMES)?.gameId).toBe("rebuilt");
    expect(findRecap(out.recaps, "2026MIKET", "tba", GAMES)?.gameId).toBe("rebuilt");
    expect(findRecap(out.recaps, "reefscape", "tba", GAMES)).toBeNull();
    expect(findRecap(out.recaps, "nope", "tba", GAMES)).toBeNull();
  });
});

describe("planRecaps: forms and judging (T-112), by game", () => {
  const tz = "America/Detroit";
  const events = [
    { key: "2026miket", dateStart: "2026-03-05", dateEnd: "2026-03-07", timezone: tz },
    { key: "2026mimid", dateStart: "2026-04-08", dateEnd: "2026-04-10", timezone: tz },
    { key: "2027miket", dateStart: "2027-03-04", dateEnd: "2027-03-06", timezone: tz },
  ];
  const plan = (over: Partial<RecapPlanInput> = {}) => planWith({ judgingEvents: events, awardLabel: (id) => id.toUpperCase(), ...over });
  const mine = (id: string, iso: string, awards: string[] = []) => card({ id, createdByUid: ME, updatedByUid: ME, createdAt: Date.parse(iso), updatedAt: Date.parse(iso), awards });

  it("gives a judge with no other fact a recap of the game whose events the cards belong to", () => {
    const out = plan({ judgeCards: [mine("a", "2026-03-06T17:00:00Z", ["impact"]), mine("b", "2026-03-20T17:00:00Z", ["innovate"]), mine("c", "2027-02-10T17:00:00Z")] });
    expect(out.recaps.map((r) => [r.gameId, r.parts.map((p) => p.id)])).toEqual([["rebuilt", ["judging"]]]);
    expect(out.recaps[0].parts[0].stats.find((s) => s.id === "cards-written")?.value).toBe(2);
    expect(out.recaps[0].parts[0].items).toEqual(["IMPACT", "INNOVATE"]);
    expect(out.pending).toEqual([{ gameId: "biocore", name: "BIOCORE" }]);
  });

  it("shows nothing for cards by someone else, or outside every event", () => {
    const out = plan({ judgeCards: [card({ id: "x", createdAt: Date.parse("2026-03-06T17:00:00Z"), updatedAt: Date.parse("2026-03-06T17:00:00Z") }), mine("late", "2026-07-15T17:00:00Z")] });
    expect(out).toEqual({ recaps: [], pending: [] });
  });

  it("adds the form screens only when form entries are passed, across the game's events", () => {
    expect(plan({ entries: [entry({})] }).recaps[0].parts.map((p) => p.id)).toEqual(["scouting"]);
    const withForms = plan({
      entries: [entry({})],
      formEntries: [formEntry({ id: "f1", formId: "pit" }), formEntry({ id: "f2", formId: "pit", teamNumber: 33, eventCode: "2026mimid" }), formEntry({ id: "f3", formId: "drive", uid: OTHER })],
      formLabel: (e) => (e.formId === "pit" ? "Pit Scout" : e.formId),
    });
    expect(withForms.recaps[0].parts.map((p) => p.id)).toEqual(["scouting", "form:pit"]);
    expect(withForms.recaps[0].parts[1]).toMatchObject({ title: "Pit Scout", headline: "You filled in Pit Scout 2 times." });
  });

  it("makes a person with only form entries appear when the entries are passed", () => {
    expect(plan({ formEntries: [formEntry({})] }).recaps.map((r) => r.gameId)).toEqual(["rebuilt"]);
    expect(plan({})).toEqual({ recaps: [], pending: [] });
  });
});

describe("planRecaps: the team's awards and recap dates (T-113), by game", () => {
  const tz = "America/Detroit";
  const events = [
    { key: "2026miket", dateStart: "2026-03-05", dateEnd: "2026-03-07", timezone: tz },
    { key: "2026mimid", dateStart: "2026-04-08", dateEnd: "2026-04-10", timezone: tz },
  ];
  const config = (awards: RecapAward[], recapDates: Record<string, string> = {}): RecapConfig => ({ ...EMPTY_RECAP_CONFIG, version: 1, awards, recapDates });
  const award = (over: Partial<RecapAward> = {}): RecapAward => ({ id: "a1", title: "Judges' Award", eventKey: "2026miket", judgeAwardId: null, people: [ME], ...over });
  const plan = (over: Partial<RecapPlanInput> = {}) => planWith({ judgingEvents: events, ...over });
  const at = (iso: string) => Date.parse(iso);

  it("awards from every event of the game land on the game's awards screen", () => {
    const out = plan({ recapConfig: config([award(), award({ id: "a2", title: "Imagery Award", eventKey: "2026mimid" })]) });
    expect(out.recaps.map((r) => r.gameId)).toEqual(["rebuilt"]);
    expect(out.recaps[0].parts.find((p) => p.id === "awards")?.items).toEqual(["Judges' Award", "Imagery Award"]);
  });

  it("an award for someone else, or a banquet award with no event, adds nothing", () => {
    expect(plan({ recapConfig: config([award({ people: [OTHER] }), award({ id: "a2", title: "Banquet", eventKey: null })]) })).toEqual({ recaps: [], pending: [] });
  });

  it("an award tied to a Judge Book award is credited to the people who worked its cards inside that event's window", () => {
    const elsewhere = card({ id: "c2", createdByUid: ME, updatedByUid: ME, createdAt: at("2026-04-09T17:00:00Z"), updatedAt: at("2026-04-09T17:00:00Z"), awards: ["impact"] });
    const out = plan({ judgeCards: [elsewhere], recapConfig: config([award({ people: [], judgeAwardId: "impact" })]) });
    expect(out.recaps[0].parts.some((p) => p.id === "awards")).toBe(false);
    const mineCard = card({ id: "c1", createdByUid: ME, updatedByUid: ME, createdAt: at("2026-03-06T17:00:00Z"), updatedAt: at("2026-03-06T17:00:00Z"), awards: ["impact"] });
    const credited = plan({ judgeCards: [mineCard], recapConfig: config([award({ people: [], judgeAwardId: "impact" })]) });
    expect(credited.recaps[0].parts.find((p) => p.id === "awards")?.items).toEqual(["Judges' Award"]);
  });

  it("a team's recap date (the latest of the game's events) holds an ended game back, and opens one still running", () => {
    const held = plan({ entries: [entry({}), entry({ id: "2", eventCode: "2026mimid" })], recapConfig: config([], { "2026miket": "2026-05-10", "2026mimid": "2026-07-01" }) });
    expect(held.recaps).toEqual([]);
    expect(held.pending.map((p) => p.gameId)).toEqual(["rebuilt"]);
    const early = plan({ entries: [entry({})], now: new Date("2026-03-06T12:00:00Z"), recapConfig: config([], { "2026miket": "2026-03-06" }) });
    expect(early.recaps.map((r) => r.gameId)).toEqual(["rebuilt"]);
  });

  it("the caller's own recap date wins over the team's", () => {
    const out = plan({ entries: [entry({})], recapDate: () => "2026-05-01", recapConfig: config([], { "2026miket": "2026-07-01" }) });
    expect(out.recaps.map((r) => r.gameId)).toEqual(["rebuilt"]);
  });
});

describe("teamRecapDate and isGameRecapOpen (T-203)", () => {
  const config = (recapDates: Record<string, string>): RecapConfig => ({ ...EMPTY_RECAP_CONFIG, recapDates });
  it("a date stored under the game wins; else the latest of its events; else none", () => {
    expect(teamRecapDate(config({ rebuilt: "2026-01-01", "2026miket": "2026-09-01" }), "rebuilt", ["2026miket"])).toBe("2026-01-01");
    expect(teamRecapDate(config({ "2026miket": "2026-05-10", "2026mimid": "2026-07-01" }), "rebuilt", ["2026miket", "2026mimid"])).toBe("2026-07-01");
    expect(teamRecapDate(undefined, "rebuilt", ["2026miket"])).toBeNull();
  });
  it("never opens with neither a recap date nor a Championship date", () => {
    expect(isGameRecapOpen({ recapDate: null, championshipEnd: null, now: NOW })).toBe(false);
    expect(isGameRecapOpen({ recapDate: "2026-06-01", championshipEnd: null, now: NOW })).toBe(true);
  });
});

describe("planRecaps: season ends, old games and prescouting (owner follow-up to T-203, 2026-12-08)", () => {
  const OLD: RecapGame[] = [{ id: "chargedup", name: "CHARGED UP", apiSeason: 2023 }, ...GAMES];
  const seasons = (s: RecapConfig["seasons"]): RecapConfig => ({ ...EMPTY_RECAP_CONFIG, seasons: s });
  it("opens an old game with no Championship date once a later season has ended (never 'still running')", () => {
    const out = planWith({ games: OLD, sessions: [session({ id: "a", seasonId: "chargedup" })] });
    expect(out.recaps.map((r) => r.gameId)).toEqual(["chargedup"]);
    expect(out.pending).toEqual([]);
  });
  it("keeps the newest game with no date pending", () => {
    const out = planWith({ sessions: [session({ id: "a", seasonId: "biocore" })] });
    expect(out.pending).toEqual([{ gameId: "biocore", name: "BIOCORE" }]);
  });
  it("the team's season end replaces the Championship date", () => {
    const later = planWith({ entries: [entry({})], recapConfig: seasons({ rebuilt: { end: "2026-07-01", prescout: [] } }) });
    expect(later.recaps.map((r) => r.gameId)).toEqual([]);
    expect(later.pending).toEqual([{ gameId: "rebuilt", name: "REBUILT" }]);
    const earlier = planWith({ entries: [entry({})], now: new Date("2026-04-20T12:00:00Z"), recapConfig: seasons({ rebuilt: { end: "2026-04-10", prescout: [] } }) });
    expect(earlier.recaps.map((r) => [r.gameId, r.dateEnd])).toEqual([["rebuilt", "2026-04-10"]]);
  });
  it("moves practice on a prescouting game, done during the season, into that season's recap; earlier practice stays with its own game", () => {
    const out = planWith({
      recapConfig: seasons({ rebuilt: { end: null, prescout: ["reefscape"] } }),
      sessions: [
        session({ id: "during", seasonId: "reefscape", startedAt: "2025-10-01T12:00:00Z", finishedAt: "2025-10-01T12:30:00Z" }),
        session({ id: "before", seasonId: "reefscape", startedAt: "2025-03-01T12:00:00Z", finishedAt: "2025-03-01T12:30:00Z" }),
        session({ id: "own", seasonId: "rebuilt" }),
      ],
    });
    const sessionsOf = (id: string) => out.recaps.find((r) => r.gameId === id)?.parts.find((p) => p.id === "practice")?.stats.find((s) => s.id === "sessions")?.value;
    expect(sessionsOf("rebuilt")).toBe(2);
    expect(sessionsOf("reefscape")).toBe(1);
  });
});

describe("T-253: recap opening day and events before joining", () => {
  const tz = "America/Detroit";
  const events = [
    { key: "2026miket", dateStart: "2026-03-05", dateEnd: "2026-03-07", timezone: tz },
    { key: "2026mimid", dateStart: "2026-04-08", dateEnd: "2026-04-10", timezone: tz },
  ];
  const assigned = { judgingEvents: events, assignedEventKeys: ["2026miket"], assignedMatchesByKey: new Map([["2026miket", 4]]) };

  it("leaves out an event that ended before the person joined, and keeps it otherwise", () => {
    expect(planWith(assigned).recaps.map((r) => r.gameId)).toEqual(["rebuilt"]);
    expect(planWith({ ...assigned, joinedAtMs: Date.parse("2026-03-01T00:00:00Z") }).recaps.map((r) => r.gameId)).toEqual(["rebuilt"]);
    expect(planWith({ ...assigned, joinedAtMs: Date.parse("2026-04-01T00:00:00Z") }).recaps).toEqual([]);
  });

  it("a separate opening day wins over the season end", () => {
    const config: RecapConfig = { ...EMPTY_RECAP_CONFIG, seasons: { rebuilt: { end: "2026-05-02", prescout: [], opens: "2026-06-20" } } };
    expect(teamRecapDate(config, "rebuilt", [])).toBe("2026-06-20");
    expect(teamRecapDate({ ...config, seasons: { rebuilt: { end: "2026-05-02", prescout: [] } } }, "rebuilt", [])).toBe("2026-05-02");
    const out = planWith({ ...assigned, recapConfig: config });
    expect(out.recaps).toEqual([]);
    expect(out.pending.map((p) => p.gameId)).toContain("rebuilt");
  });
});
