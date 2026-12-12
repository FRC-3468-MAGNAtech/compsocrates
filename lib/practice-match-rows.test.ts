import { describe, expect, it } from "vitest";
import {
  ALL_EVENTS,
  buildMatchRows,
  offersAllEvents,
  pickRandomMatchRow,
  resolveEventChoice,
  rowsForEventChoice,
  sortMatchRows,
  type MatchRow,
} from "@/lib/practice-match-rows";
import type { LibraryMatch } from "@/lib/match-library";
import type { PracticeSession } from "@/lib/practice-sessions";

function makeMatch(overrides: Partial<LibraryMatch> & Pick<LibraryMatch, "id" | "matchNumber">): LibraryMatch {
  return {
    seasonId: "rebuilt",
    eventCode: "USWABON1",
    eventName: "Rookie Rumble",
    matchType: "Qualification",
    video: null,
    importedAt: new Date().toISOString(),
    scoresUpdatedAt: new Date().toISOString(),
    alliances: {
      red: { teams: [100, 200], score: 30, penaltyPoints: 0, difficulty: "easy" },
      blue: { teams: [300, 400], score: 90, penaltyPoints: 0, difficulty: "hard" },
    },
    ...overrides,
  };
}

function makeSession(overrides: Partial<PracticeSession>): PracticeSession {
  return {
    id: "PS-TEST01",
    teamId: "team-1",
    uid: "uid-1",
    scoutName: "Test Scout",
    kind: "solo",
    seasonId: "rebuilt",
    mode: "trial",
    difficulty: "easy",
    libraryMatchId: "USWABON1_Q1",
    eventCode: "USWABON1",
    alliance: "red",
    robots: [100, 200],
    status: "in-progress",
    completedRobots: [],
    entryIds: [],
    accuracy: null,
    scoutedTotal: null,
    penaltyPoints: null,
    officialScore: null,
    platform: "pc",
    flags: [],
    excluded: false,
    lobbyId: null,
    pairId: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    matchType: null,
    matchNumber: null,
    allianceTeams: null,
    streamUrl: null,
    streamStartSec: null,
    streamEndSec: null,
    ...overrides,
  };
}

describe("buildMatchRows", () => {
  it("produces one row per alliance that matches the chosen difficulty", () => {
    const match = makeMatch({ id: "USWABON1_Q1", matchNumber: 1 });
    const rows = buildMatchRows([match], [], "uid-1", "easy");
    expect(rows).toHaveLength(1);
    expect(rows[0].alliance).toBe("red");

    const hardRows = buildMatchRows([match], [], "uid-1", "hard");
    expect(hardRows).toHaveLength(1);
    expect(hardRows[0].alliance).toBe("blue");
  });

  it("marks a row Fresh when no session references it", () => {
    const match = makeMatch({ id: "USWABON1_Q1", matchNumber: 1 });
    const rows = buildMatchRows([match], [], "uid-1", "easy");
    expect(rows[0].status).toBe("fresh");
    expect(rows[0].byYou).toBe(false);
  });

  it("marks a row Opened when an in-progress/paused session references it, Scouted beats Opened", () => {
    const match = makeMatch({ id: "USWABON1_Q1", matchNumber: 1 });
    const inProgress = makeSession({ libraryMatchId: "USWABON1_Q1", alliance: "red", status: "in-progress", uid: "uid-2" });
    const opened = buildMatchRows([match], [inProgress], "uid-1", "easy");
    expect(opened[0].status).toBe("opened");
    expect(opened[0].byYou).toBe(false);

    const completed = makeSession({ libraryMatchId: "USWABON1_Q1", alliance: "red", status: "completed", uid: "uid-1" });
    const scouted = buildMatchRows([match], [inProgress, completed], "uid-1", "easy");
    expect(scouted[0].status).toBe("scouted");
    expect(scouted[0].byYou).toBe(true);
  });

  it("never includes the official score or penalty points in a row", () => {
    const match = makeMatch({ id: "USWABON1_Q1", matchNumber: 1 });
    const rows = buildMatchRows([match], [], "uid-1", "easy");
    expect(rows[0]).not.toHaveProperty("score");
    expect(rows[0]).not.toHaveProperty("penaltyPoints");
  });
});

describe("sortMatchRows", () => {
  it("sorts Fresh before Opened before Scouted, then by match number within each group", () => {
    const rows: MatchRow[] = [
      { libraryMatchId: "a", eventCode: "USWABON1", matchType: "Qualification", matchNumber: 5, alliance: "red", teams: [], difficulty: "easy", hasVideo: true, status: "scouted", byYou: false },
      { libraryMatchId: "b", eventCode: "USWABON1", matchType: "Qualification", matchNumber: 2, alliance: "red", teams: [], difficulty: "easy", hasVideo: true, status: "fresh", byYou: false },
      { libraryMatchId: "c", eventCode: "USWABON1", matchType: "Qualification", matchNumber: 1, alliance: "red", teams: [], difficulty: "easy", hasVideo: true, status: "fresh", byYou: false },
      { libraryMatchId: "d", eventCode: "USWABON1", matchType: "Qualification", matchNumber: 3, alliance: "red", teams: [], difficulty: "easy", hasVideo: true, status: "opened", byYou: false },
    ];
    const sorted = sortMatchRows(rows);
    expect(sorted.map((r) => r.libraryMatchId)).toEqual(["c", "b", "d", "a"]);
  });
});

describe("pickRandomMatchRow", () => {
  it("prefers Fresh rows", () => {
    const rows: MatchRow[] = [
      { libraryMatchId: "scouted", eventCode: "USWABON1", matchType: "Qualification", matchNumber: 1, alliance: "red", teams: [], difficulty: "easy", hasVideo: true, status: "scouted", byYou: false },
      { libraryMatchId: "fresh", eventCode: "USWABON1", matchType: "Qualification", matchNumber: 2, alliance: "red", teams: [], difficulty: "easy", hasVideo: true, status: "fresh", byYou: false },
    ];
    for (let i = 0; i < 10; i++) {
      expect(pickRandomMatchRow(rows)?.libraryMatchId).toBe("fresh");
    }
  });

  it("falls back to Opened, then Scouted, if nothing is Fresh", () => {
    const openedOnly: MatchRow[] = [
      { libraryMatchId: "opened", eventCode: "USWABON1", matchType: "Qualification", matchNumber: 1, alliance: "red", teams: [], difficulty: "easy", hasVideo: true, status: "opened", byYou: false },
    ];
    expect(pickRandomMatchRow(openedOnly)?.libraryMatchId).toBe("opened");

    const scoutedOnly: MatchRow[] = [
      { libraryMatchId: "scouted", eventCode: "USWABON1", matchType: "Qualification", matchNumber: 1, alliance: "red", teams: [], difficulty: "easy", hasVideo: true, status: "scouted", byYou: false },
    ];
    expect(pickRandomMatchRow(scoutedOnly)?.libraryMatchId).toBe("scouted");
  });

  it("returns null when there are no rows", () => {
    expect(pickRandomMatchRow([])).toBeNull();
  });
});

describe("buildMatchRows with a CS-imported match", () => {
  it("skips an alliance CS never imported and carries the CS source for session writes", () => {
    const imported = makeMatch({
      id: "cs:2026arli_Q12",
      matchNumber: 12,
      alliances: {
        red: { teams: [254, 971, 1678], score: 88, penaltyPoints: 6, difficulty: "medium" },
        blue: { teams: [], score: 0, penaltyPoints: 0, difficulty: "medium" },
      },
      cs: { matchKey: "2026arli_qm12", docIds: { red: "d-red" } },
    });
    const rows = buildMatchRows([imported], [], "uid-1", "medium");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ libraryMatchId: "cs:2026arli_Q12", alliance: "red", cs: { docIds: { red: "d-red" } }, eventName: "Rookie Rumble" });
  });

  it("a session CS wrote counts as scouted for the same imported match and alliance", () => {
    const imported = makeMatch({ id: "cs:2026arli_Q12", matchNumber: 12, alliances: { red: { teams: [1, 2, 3], score: 88, penaltyPoints: 0, difficulty: "medium" }, blue: { teams: [], score: 0, penaltyPoints: 0, difficulty: "medium" } } });
    const session = makeSession({ libraryMatchId: "cs:2026arli_Q12", alliance: "red", status: "completed", uid: "uid-9" });
    expect(buildMatchRows([imported], [session], "uid-1", "medium")[0]).toMatchObject({ status: "scouted", byYou: false });
  });
});

// T-037: the match picker's Event select also offers "All events".
describe("event choice (All events)", () => {
  const events = [{ code: "AAA" }, { code: "BBB" }];

  it("offers All events only when there is more than one event to combine", () => {
    expect(offersAllEvents([])).toBe(false);
    expect(offersAllEvents([{ code: "AAA" }])).toBe(false);
    expect(offersAllEvents(events)).toBe(true);
  });

  it("defaults to All events and keeps a picked event", () => {
    expect(resolveEventChoice(events, null)).toBe(ALL_EVENTS);
    expect(resolveEventChoice(events, "BBB")).toBe("BBB");
    expect(resolveEventChoice(events, "GONE")).toBe(ALL_EVENTS);
    expect(resolveEventChoice([{ code: "AAA" }], null)).toBe("AAA");
    expect(resolveEventChoice([], null)).toBeNull();
  });

  it("keeps All events when picked, and falls back when it is not offered", () => {
    expect(resolveEventChoice(events, ALL_EVENTS)).toBe(ALL_EVENTS);
    expect(resolveEventChoice([{ code: "AAA" }], ALL_EVENTS)).toBe("AAA");
    expect(resolveEventChoice([], ALL_EVENTS)).toBeNull();
  });

  it("lists one event's rows, every event's rows for All events, and nothing without a choice", () => {
    const matches = [
      makeMatch({ id: "A_Q1", matchNumber: 1, eventCode: "AAA" }),
      makeMatch({ id: "B_Q1", matchNumber: 1, eventCode: "BBB" }),
    ];
    const rows = buildMatchRows(matches, [], "uid-1", null);
    expect(rows).toHaveLength(4);
    expect(rowsForEventChoice(rows, "AAA").map((r) => r.eventCode)).toEqual(["AAA", "AAA"]);
    expect(rowsForEventChoice(rows, ALL_EVENTS)).toHaveLength(4);
    expect(new Set(rowsForEventChoice(rows, ALL_EVENTS).map((r) => r.eventCode))).toEqual(new Set(["AAA", "BBB"]));
    expect(rowsForEventChoice(rows, null)).toEqual([]);
  });
});
