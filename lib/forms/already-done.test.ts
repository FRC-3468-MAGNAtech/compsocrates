import { describe, expect, it } from "vitest";
import { alreadyDoneMode, doneMatchKeys, doneTeams, listsOwnMatchesOnly, playsInMatch } from "@/lib/forms/already-done";

// T-326 to T-332: which forms show which "already done" check, and what counts as done.

describe("alreadyDoneMode", () => {
  it("marks teams on Pit Scout and Team Strategy, matches on Match Strategy and Drive Reflection, nothing elsewhere", () => {
    expect(alreadyDoneMode("pit-scout")).toBe("team");
    expect(alreadyDoneMode("team-strategy")).toBe("team");
    expect(alreadyDoneMode("match-strategy")).toBe("match");
    expect(alreadyDoneMode("drive-reflection")).toBe("match");
    expect(alreadyDoneMode("helper")).toBeNull();
    expect(alreadyDoneMode("lead-scout")).toBeNull();
    expect(alreadyDoneMode("custom")).toBeNull();
    expect(alreadyDoneMode(undefined)).toBeNull();
  });

  it("lists only the account's own matches on Match Strategy and Drive Reflection", () => {
    expect(listsOwnMatchesOnly("match-strategy")).toBe(true);
    expect(listsOwnMatchesOnly("drive-reflection")).toBe(true);
    expect(listsOwnMatchesOnly("pit-scout")).toBe(false);
    expect(listsOwnMatchesOnly("helper")).toBe(false);
  });
});

describe("doneTeams / doneMatchKeys", () => {
  const entries = [
    { teamNumber: 1111, matchKey: null, excluded: false },
    { teamNumber: 2222, matchKey: "Q3", excluded: false },
    { teamNumber: 3333, matchKey: "Q4", excluded: true },
    { teamNumber: null, matchKey: "P1" },
  ];

  it("counts every non-excluded entry with a team", () => {
    expect([...doneTeams(entries)].sort()).toEqual([1111, 2222]);
  });

  it("counts every non-excluded entry with a match", () => {
    expect([...doneMatchKeys(entries)].sort()).toEqual(["P1", "Q3"]);
  });
});

describe("playsInMatch", () => {
  const match = { redTeams: [1, 2, 3], blueTeams: [4, 5, 6] };
  const ours = (n: number) => n === 5 || n === 9;

  it("keeps a match one of our teams plays in, on either alliance", () => {
    expect(playsInMatch(match, ours, true)).toBe(true);
    expect(playsInMatch({ redTeams: [9], blueTeams: [] }, ours, true)).toBe(true);
  });

  it("drops a match none of our teams plays in", () => {
    expect(playsInMatch({ redTeams: [1, 2, 3], blueTeams: [7, 8, 10] }, ours, true)).toBe(false);
  });

  it("filters nothing while our team number is unknown", () => {
    expect(playsInMatch({ redTeams: [1], blueTeams: [2] }, () => false, false)).toBe(true);
  });
});
