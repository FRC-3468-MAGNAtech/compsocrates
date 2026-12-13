import { describe, expect, it } from "vitest";
import { eventCodeCandidates, handScoreToMatch, notInLibraryMessage } from "@/lib/library/hand-added";
import { handAddedMatchId, libraryMatchId, SHARED_HAND_ADDED_OWNER } from "@/lib/library/ids";
import { buildManualMatchDoc } from "@/lib/library/manual-match";
import { buildManualMatchDoc as buildScheduleDoc, scheduleInputFromValid } from "@/lib/library/schedule";

const score = { matchType: "Qualification" as const, matchNumber: 17, redTeams: [1111, 2222], blueTeams: [3333, 4444], redScore: 120, blueScore: 64, redPenaltyPoints: 10, bluePenaltyPoints: null };

describe("T-364: adding a hand-scored match to the Match Library", () => {
  it("turns a hand-entered score into a library match: teams and official score, unknown penalty points as 0, no video or notes", () => {
    expect(handScoreToMatch(score)).toEqual({
      matchType: "Qualification",
      matchNumber: 17,
      red: { teams: [1111, 2222], score: 120, penaltyPoints: 10 },
      blue: { teams: [3333, 4444], score: 64, penaltyPoints: 0 },
      video: null,
      notes: "",
    });
  });

  it("never takes the id an import writes: the match id plus the owner", () => {
    expect(libraryMatchId("USWABON1", "Qualification", 17)).toBe("USWABON1_Q17");
    expect(handAddedMatchId("USWABON1", "Qualification", 17, "team-a")).toBe("USWABON1_Q17_team-a");
    expect(handAddedMatchId("2026WASNO", "Playoff", 2, SHARED_HAND_ADDED_OWNER)).toBe("2026WASNO_F2_H");
  });

  it("looks the event up as typed, upper case and lower case, each once", () => {
    expect(eventCodeCandidates(" USWABON1 ")).toEqual(["USWABON1", "uswabon1"]);
    expect(eventCodeCandidates("2026wasno")).toEqual(["2026wasno", "2026WASNO"]);
    expect(eventCodeCandidates("  ")).toEqual([]);
    expect(notInLibraryMessage("USWABON1")).toContain("Admin Panel > Match Library");
  });

  it("builds a published manual doc with the official score in both programs' shapes", () => {
    const ref = { eventCode: "USWABON1", eventName: "Bonney Lake", seasonId: "decode" };
    const options = { newPublished: true, newNeedsReview: false };
    const root = buildManualMatchDoc(handScoreToMatch(score), ref, null, options, "uid-1", "2026-12-12T00:00:00.000Z");
    expect(root).toMatchObject({ origin: "manual", published: true, needsReview: false, eventCode: "USWABON1", matchType: "Qualification", matchNumber: 17 });
    expect(root.alliances.red).toMatchObject({ teams: [1111, 2222], score: 120, penaltyPoints: 10 });
    const ftc = buildScheduleDoc(scheduleInputFromValid(handScoreToMatch(score)), ref, null, "team-a", "uid-1", "2026-12-12T00:00:00.000Z", options);
    expect(ftc).toMatchObject({ origin: "manual", published: true, teamId: "team-a", eventCode: "USWABON1" });
    expect(ftc.alliances).toEqual({ red: { teams: [1111, 2222], score: 120, penaltyPoints: 10 }, blue: { teams: [3333, 4444], score: 64, penaltyPoints: 0 } });
  });
});
