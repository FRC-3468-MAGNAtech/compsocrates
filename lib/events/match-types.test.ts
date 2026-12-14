import { describe, expect, it } from "vitest";
import { PROGRAMS } from "@/config/programs";
import { keepPlayedTypes, matchTypesFor } from "./match-types";

// T-320: FTC plays no practice matches at events, so it never shows the Practice level.

describe("match levels a program plays", () => {
  it("FRC keeps Practice; FTC drops it", () => {
    expect(matchTypesFor(PROGRAMS.frc.event)).toEqual(["Practice", "Qualification", "Playoff"]);
    expect(matchTypesFor(PROGRAMS.ftc.event)).toEqual(["Qualification", "Playoff"]);
  });
  it("filters any option list by its level", () => {
    const options = [{ v: "Practice" }, { v: "Qualification" }, { v: "Playoff" }];
    expect(keepPlayedTypes(options, { practiceMatches: false }, (o) => o.v)).toEqual([{ v: "Qualification" }, { v: "Playoff" }]);
    expect(keepPlayedTypes(options, { practiceMatches: true }, (o) => o.v)).toHaveLength(3);
  });
});
