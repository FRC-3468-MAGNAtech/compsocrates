import { describe, expect, it } from "vitest";
import { ftcDocToScoutEntry } from "@/data/ftc/scouting";
import { rebuiltEntry } from "@/lib/analytics/cs-test-fixtures";
import { allianceObjectives, predictionFactsSentence, predictionGame, predictionHistory, predictionShapeFor, predictTeams } from "@/lib/analytics/match-prediction";
import { entryPredictionDoc } from "@/lib/analytics/rescout-docs";
import { ftcProgramData } from "@/lib/ftc/program-data";
import { DEFAULT_PREDICTION_SHAPE } from "@/lib/games/common";
import type { ScoutEntry } from "@/lib/scout-entries";

// T-007: Match Prediction for a program with its own game (BIOBUZZ: flat values, no CS document, alliance roles, no starting position, no points scale for a role).

const plugins = ftcProgramData.games.plugins;
const GAME = "BIOBUZZ";

function ftcEntry(id: string, team: number, values: Record<string, unknown>, o: { practice?: boolean; matchType?: "Practice" | "Qualification"; formId?: string; matchNumber?: number } = {}): ScoutEntry {
  return ftcDocToScoutEntry(id, {
    teamId: "team-a",
    uid: "uid-1",
    scoutName: "Scout",
    source: o.practice ? "practice" : "event",
    mode: o.practice ? "trial" : null,
    sessionId: o.practice ? "S1" : null,
    libraryMatchId: null,
    eventCode: "2026-USTXAUS1",
    matchType: o.matchType ?? "Qualification",
    matchNumber: o.matchNumber ?? 5,
    teamNumber: team,
    formId: o.formId ?? "biobuzz",
    formVersion: 1,
    values,
    score: { auto: 0, teleop: 0, endgame: 0, total: 0 },
    comments: "",
    submittedAt: "2026-01-10T15:00:00.000Z",
    excluded: false,
    autoFlags: [],
    manualFlags: [],
    accuracy: null,
  });
}

// 7000: two live matches, one scouted as the Hive scout (Tip Hive 2 = 40) and one as the Garden scout (10), plus a practice run.
const entries = [
  ftcEntry("e1", 7000, { autoLeave: true, autoPark: true, endgamePark: false, teleTipHive: 2 }),
  ftcEntry("e2", 7000, { autoLeave: true, endgamePark: true, gardenPollenNectar: 10 }, { matchNumber: 6 }),
  ftcEntry("e3", 7000, { endgamePark: true }, { practice: true }),
  ftcEntry("e4", 7001, { autoLeave: true, endgamePark: false }),
];

describe("predictionGame", () => {
  it("is the default program's current game with no program plugins, and the program's default season game with them", () => {
    expect(predictionGame().id).toBe("REBUILT");
    expect(predictionGame(plugins, ftcProgramData.games.defaultSeasonId)).toEqual({ id: GAME, label: "BIOBUZZ" });
  });
});

describe("predictionHistory for a program game", () => {
  it("rebuilds each entry's document with its team number and practice markers, and skips forms that no game owns", () => {
    const pit = ftcEntry("p", 7000, {}, { formId: "pit-scout" });
    const { docs, skipped } = predictionHistory([...entries, pit, { ...entries[0], id: "x", excluded: true }], GAME, plugins);
    expect(docs).toHaveLength(4);
    expect(skipped).toBe(1);
    expect(docs.map((d) => d.teamNumber)).toEqual(["7000", "7000", "7000", "7001"]);
    expect(docs[2]).toMatchObject({ isPracticeScouting: true, practiceMode: "trial" });
    expect(docs[0].isPracticeScouting).toBeUndefined();
  });

  it("marks an event practice match as practice", () => {
    expect(entryPredictionDoc(ftcEntry("m", 7000, {}, { matchType: "Practice" }), plugins)?.doc.matchType).toBe("practice");
  });

  it("leaves the default program's documents as the adapter built them", () => {
    const { docs } = predictionHistory([rebuiltEntry("a", { team: "254" })]);
    expect(docs[0].teamNumber).toBe("254");
  });
});

describe("BIOBUZZ prediction", () => {
  const { docs } = predictionHistory(entries, GAME, plugins);
  const predict = (source: "official" | "practice" | "combined") => predictTeams(["7000", "7001", "7002"], docs, source, 85, GAME, plugins);

  it("estimates a robot from its own points only, so an alliance objective is never inside it", () => {
    const official = predict("official").get("7000")!;
    // Leave 3 + Park 5 = 8 and Leave 3 + Endgame Park 5 = 8: the Tip Hive (40) and Garden (10) points are left out.
    expect(official.estimatedPoints).toBe(8);
    expect(official.sampleSize).toBe(2);
  });

  it("shows each alliance objective as the mean over the entries that recorded it", () => {
    const team = predict("combined").get("7000")!;
    expect(team.sampleSize).toBe(3);
    expect(team.objectives).toEqual({ hive: 40, garden: 10 });
    expect(predict("combined").get("7001")!.objectives).toEqual({ hive: null, garden: null });
  });

  it("takes the success share from the Endgame Park toggle and honours the data source", () => {
    expect(predict("official").get("7000")!.climbProbability).toBe(50);
    expect(predict("practice").get("7000")!.climbProbability).toBe(100);
    expect(predict("combined").get("7000")!.climbProbability).toBe(67);
    expect(predict("official").get("7001")!.climbProbability).toBe(0);
  });

  it("has no history for a team with no entries", () => {
    expect(predict("combined").get("7002")).toMatchObject({ sampleSize: 0, estimatedPoints: 0, climbProbability: 0 });
  });
});

describe("predictionShapeFor", () => {
  it("is REBUILT's shape for a game with no `prediction` block, and the game's own otherwise", () => {
    expect(predictionShapeFor("REBUILT")).toEqual(DEFAULT_PREDICTION_SHAPE);
    expect(predictionShapeFor(GAME, plugins)).toEqual({
      startingPosition: false,
      role: false,
      successLabel: "Park %",
      objectives: [
        { id: "hive", label: "Hive tips and Hive cell at the end" },
        { id: "garden", label: "Flowers and Garden at the end" },
      ],
    });
  });
});

describe("predictionFactsSentence", () => {
  it("lists only the columns the game has, and the default sentence is the page's original wording", () => {
    expect(predictionFactsSentence(DEFAULT_PREDICTION_SHAPE)).toBe("predicted starting position, role, climb probability and estimated points");
    expect(predictionFactsSentence(predictionShapeFor(GAME, plugins))).toBe("park probability and estimated points");
    expect(predictionFactsSentence({ startingPosition: false, role: false, successLabel: null, objectives: [] })).toBe("estimated points");
  });
});

describe("allianceObjectives", () => {
  const { docs } = predictionHistory(entries, GAME, plugins);
  const predictions = predictTeams(["7000", "7001"], docs, "combined", 85, GAME, plugins);
  const shape = predictionShapeFor(GAME, plugins);

  it("(mean mode, no robot shares) averages the teams that have a figure, so a team with none does not pull it down and nothing is counted twice", () => {
    expect(allianceObjectives(["7000", "7001"], predictions, shape)).toEqual([
      { id: "hive", label: "Hive tips and Hive cell at the end", points: 40, teams: 1 },
      { id: "garden", label: "Flowers and Garden at the end", points: 10, teams: 1 },
    ]);
  });

  it("is null when no team of the alliance has a figure, and empty for a game with no alliance objectives", () => {
    expect(allianceObjectives(["7001"], predictions, shape).map((o) => o.points)).toEqual([null, null]);
    expect(allianceObjectives(["7000"], predictions, DEFAULT_PREDICTION_SHAPE)).toEqual([]);
  });
});
