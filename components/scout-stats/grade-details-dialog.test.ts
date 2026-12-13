import { describe, expect, it } from "vitest";
import { sortGradeForms } from "./grade-details-dialog";

const form = (id: string, accuracy: number | null, counted = true, leftOut = false) => ({ id, matchLabel: id, teamNumber: 1, accuracy, counted, leftOut });

describe("sortGradeForms (T-377)", () => {
  const forms = [form("Q1", 58, false, true), form("Q2", 74), form("Q3", null, false), form("Q4", 87)];

  it("keeps match order by default", () => {
    expect(sortGradeForms(forms, "match").map((f) => f.id)).toEqual(["Q1", "Q2", "Q3", "Q4"]);
  });

  it("puts left-out and unscored forms at the bottom when high first, at the top when low first", () => {
    expect(sortGradeForms(forms, "desc").map((f) => f.id).slice(0, 2)).toEqual(["Q4", "Q2"]);
    expect(sortGradeForms(forms, "desc").map((f) => f.id).slice(2).sort()).toEqual(["Q1", "Q3"]);
    expect(sortGradeForms(forms, "asc").map((f) => f.id).slice(0, 2).sort()).toEqual(["Q1", "Q3"]);
    expect(sortGradeForms(forms, "asc").map((f) => f.id).slice(2)).toEqual(["Q2", "Q4"]);
  });
});
