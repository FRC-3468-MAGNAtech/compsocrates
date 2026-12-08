import { describe, expect, it } from "vitest";
import { bestScoutGameName, bestScoutSeason, bestScoutSeasonNote, countsForBestScout, dayAfter } from "@/lib/achievements/showcase-season";

const games = [
  { id: "game_b", name: "GAME B", apiSeason: 2026 },
  { id: "game_a", name: "GAME A", apiSeason: 2025 },
  { id: "game_old", name: "GAME OLD", apiSeason: 2023 },
];
const otherGames = [{ apiSeason: 2027, name: "GAME C", upcoming: true }, { apiSeason: 2024, name: "GAME X" }];
const ends = [{ apiSeason: 2026, date: "2026-05-02" }];
const at = (iso: string) => Date.parse(iso);

describe("dayAfter", () => {
  it("is 00:00 UTC on the next day, and null for a malformed date", () => {
    expect(dayAfter("2026-05-02")).toBe(at("2026-05-03T00:00:00Z"));
    expect(dayAfter("5-2-26")).toBeNull();
  });
});

describe("bestScoutSeason", () => {
  it("before any end date passes: the current game with no cut-off", () => {
    expect(bestScoutSeason({ games, otherGames, championshipEnds: ends, fallbackSeasonId: "game_b", now: at("2026-04-01T00:00:00Z") })).toEqual({ seasonId: "game_b", name: "GAME B", startsAt: null, scoutable: true });
  });

  it("after the Championship: the next season's upcoming game, from the day after", () => {
    expect(bestScoutSeason({ games, otherGames, championshipEnds: ends, fallbackSeasonId: "game_b", now: at("2026-12-08T00:00:00Z") })).toEqual({ seasonId: "game_c", name: "GAME C", startsAt: at("2026-05-03T00:00:00Z"), scoutable: false });
  });

  it("once the next game has a setup, it is used and is scoutable", () => {
    const withC = [{ id: "game_c", name: "GAME C", apiSeason: 2027 }, ...games];
    expect(bestScoutSeason({ games: withC, otherGames, championshipEnds: ends, fallbackSeasonId: "game_b", now: at("2027-02-01T00:00:00Z") })).toMatchObject({ seasonId: "game_c", scoutable: true });
  });

  it("a season-start program: the end of the previous season leads to the game already played", () => {
    expect(bestScoutSeason({ games, championshipEnds: [{ apiSeason: 2025, date: "2026-05-02" }], fallbackSeasonId: "game_b", now: at("2026-12-08T00:00:00Z") })).toEqual({ seasonId: "game_b", name: "GAME B", startsAt: at("2026-05-03T00:00:00Z"), scoutable: true });
  });

  it("the latest ended season wins; nothing known about the next one keeps the current game with the reset date", () => {
    const r = bestScoutSeason({ games, championshipEnds: [{ apiSeason: 2025, date: "2025-04-20" }, { apiSeason: 2026, date: "2026-05-02" }], fallbackSeasonId: "game_b", now: at("2026-12-08T00:00:00Z") });
    expect(r).toEqual({ seasonId: "game_b", name: "GAME B", startsAt: at("2026-05-03T00:00:00Z"), scoutable: true });
  });
});

describe("countsForBestScout", () => {
  const season = { seasonId: "game_c", startsAt: at("2026-05-03T00:00:00Z") };
  it("the season's game from the start; never before it", () => {
    expect(countsForBestScout({ gameId: "game_c", at: "2026-06-01T00:00:00Z", practice: false }, season)).toBe(true);
    expect(countsForBestScout({ gameId: "game_c", at: "2026-05-02T20:00:00Z", practice: true }, season)).toBe(false);
  });
  it("a related game counts for practice only, from the start", () => {
    expect(countsForBestScout({ gameId: "game_old", at: "2026-06-01T00:00:00Z", practice: true }, season, ["game_old"])).toBe(true);
    expect(countsForBestScout({ gameId: "game_old", at: "2026-06-01T00:00:00Z", practice: false }, season, ["game_old"])).toBe(false);
    expect(countsForBestScout({ gameId: "game_old", at: "2026-04-01T00:00:00Z", practice: true }, season, ["game_old"])).toBe(false);
    expect(countsForBestScout({ gameId: "game_b", at: "2026-06-01T00:00:00Z", practice: true }, season, ["game_old"])).toBe(false);
  });
  it("an unknown game or an unreadable date never counts; with no start there is no date check", () => {
    expect(countsForBestScout({ gameId: null, at: "2026-06-01T00:00:00Z", practice: true }, season)).toBe(false);
    expect(countsForBestScout({ gameId: "game_c", at: null, practice: true }, season)).toBe(false);
    expect(countsForBestScout({ gameId: "game_c", at: null, practice: true }, { seasonId: "game_c", startsAt: null })).toBe(true);
  });
});

describe("bestScoutSeasonNote", () => {
  it("names the season and its start, and says when only related games can count", () => {
    const startsAt = at("2026-05-03T00:00:00Z");
    expect(bestScoutSeasonNote({ seasonId: "game_c", name: "GAME C", startsAt, scoutable: false })).toBe("GAME C season (since May 3, 2026). GAME C has no scouting yet, so only practice on older games an admin marks as related counts so far.");
    expect(bestScoutSeasonNote({ seasonId: "game_b", name: "GAME B", startsAt, scoutable: true })).toBe("GAME B season only (since May 3, 2026), plus practice on any older games an admin marks as related.");
    expect(bestScoutSeasonNote({ seasonId: "game_b", name: "GAME B", startsAt: null, scoutable: true })).toBe("GAME B only.");
  });
});

describe("bestScoutGameName", () => {
  it("names a known game, an upcoming one, or falls back to the id in capitals", () => {
    expect(bestScoutGameName("game_a", games, otherGames)).toBe("GAME A");
    expect(bestScoutGameName("game_c", games, otherGames)).toBe("GAME C");
    expect(bestScoutGameName("mystery", games, otherGames)).toBe("MYSTERY");
  });
});
