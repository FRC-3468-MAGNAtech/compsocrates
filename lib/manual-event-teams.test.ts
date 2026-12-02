import { describe, expect, it } from "vitest";
import type { EventTeam } from "@/lib/events/types";
import { MAX_MANUAL_TEAMS, formatTeamNumbers, manualOnlyNumbers, manualTeam, parseTeamNumbers, readManualTeams, withManualTeams } from "@/lib/manual-event-teams";

const official = (n: number): EventTeam => ({ teamNumber: n, nameShort: `Real ${n}`, nameFull: `Real ${n} Full`, city: "X", stateProv: "WA", country: "USA", rookieYear: 2010 });

describe("parseTeamNumbers", () => {
  it("splits on commas, spaces, semicolons and new lines, sorts and de-duplicates", () => {
    expect(parseTeamNumbers("4242, 254\n971;254  #1678").numbers).toEqual([254, 971, 1678, 4242]);
  });
  it("reports entries that are not team numbers, once each", () => {
    const r = parseTeamNumbers("254 abc 0 123456 12x 254 abc");
    expect(r.numbers).toEqual([254]);
    expect(r.rejected).toEqual(["abc", "0", "123456", "12x"]);
  });
  it("reads empty text as nothing", () => {
    expect(parseTeamNumbers("  \n ,; ")).toEqual({ numbers: [], rejected: [], overLimit: false });
  });
  it("drops numbers past the ceiling and says so", () => {
    const text = Array.from({ length: MAX_MANUAL_TEAMS + 5 }, (_, i) => i + 1).join(" ");
    const r = parseTeamNumbers(text);
    expect(r.numbers).toHaveLength(MAX_MANUAL_TEAMS);
    expect(r.overLimit).toBe(true);
  });
});

describe("readManualTeams", () => {
  it("reads a stored number list, matching the event code exactly then ignoring case", () => {
    expect(readManualTeams({ USWABON1: [5, 3, 5] }, "USWABON1")).toEqual([3, 5]);
    expect(readManualTeams({ "2026arli": [971, 254] }, "2026ARLI")).toEqual([254, 971]);
  });
  it("accepts string items and a comma string, skips junk", () => {
    expect(readManualTeams({ E: ["254", " 971 ", "x", 0, 1.5] }, "E")).toEqual([254, 971]);
    expect(readManualTeams({ E: "254, 971" }, "E")).toEqual([254, 971]);
  });
  it("reads anything else (missing key, old per-alliance object, no record) as none", () => {
    expect(readManualTeams({ E: { red: [1, 2, 3] } }, "E")).toEqual([]);
    expect(readManualTeams({ E: [1] }, "OTHER")).toEqual([]);
    expect(readManualTeams(undefined, "E")).toEqual([]);
    expect(readManualTeams([1, 2], "E")).toEqual([]);
  });
});

describe("withManualTeams", () => {
  it("adds placeholders for numbers the official list lacks, sorted, flagged manual", () => {
    const merged = withManualTeams([official(100), official(300)], [200, 400]);
    expect(merged.map((t) => t.teamNumber)).toEqual([100, 200, 300, 400]);
    expect(merged[1]).toEqual(manualTeam(200));
    expect(merged[1].manual).toBe(true);
    expect(merged[0].manual).toBeUndefined();
  });
  it("lets the official entry win when a manual number is later published", () => {
    const merged = withManualTeams([official(100), official(200)], [200]);
    expect(merged).toHaveLength(2);
    expect(merged[1].nameShort).toBe("Real 200");
    expect(manualOnlyNumbers([official(100), official(200)], [200, 300])).toEqual([300]);
  });
  it("returns the official list itself when there is nothing to add", () => {
    const list = [official(1)];
    expect(withManualTeams(list, [])).toBe(list);
    expect(withManualTeams(list, [1])).toBe(list);
  });
  it("works on an empty official list (the unpublished event)", () => {
    expect(withManualTeams([], [30, 10]).map((t) => t.teamNumber)).toEqual([10, 30]);
  });
});

describe("formatTeamNumbers", () => {
  it("joins with commas", () => {
    expect(formatTeamNumbers([1, 22, 333])).toBe("1, 22, 333");
    expect(formatTeamNumbers([])).toBe("");
  });
});
