import { describe, expect, it } from "vitest";
import { FRC_PROGRAM } from "@/config/programs/frc";
import { FTC_PROGRAM } from "@/config/programs/ftc";
import { GUIDELINE_LIMITS, guidelinesFor, normalizeGuidelines, normalizeQuestions, questionsFromText, questionsProblem, questionsToText, setAwardQuestions } from "@/lib/judge-book/guidelines";
import { canEditGuidelines, canEditJudgeBook } from "@/lib/judge-book/model";

describe("normalizeQuestions", () => {
  it("trims, drops blanks and repeats (any case), cuts long text and caps the count", () => {
    expect(normalizeQuestions(["  Why? ", "", "why?", 5, null, "How?"])).toEqual(["Why?", "How?"]);
    expect(normalizeQuestions(["q".repeat(300)])[0]).toHaveLength(GUIDELINE_LIMITS.questionLength);
    expect(normalizeQuestions(Array.from({ length: 30 }, (_, i) => `Q${i}`))).toHaveLength(GUIDELINE_LIMITS.questionsPerAward);
    expect(normalizeQuestions("not a list")).toEqual([]);
  });
});

describe("normalizeGuidelines", () => {
  it("keeps awards that have a question and skips anything of the wrong shape", () => {
    expect(normalizeGuidelines({ a: ["Q?"], b: [], c: "text", " d ": ["R?"], "": ["x"] })).toEqual({ a: ["Q?"], d: ["R?"] });
    expect(normalizeGuidelines(null)).toEqual({});
    expect(normalizeGuidelines(["a"])).toEqual({});
    expect(guidelinesFor({ a: ["Q?"] }, "a")).toEqual(["Q?"]);
    expect(guidelinesFor({ a: ["Q?"] }, "z")).toEqual([]);
  });
});

describe("setAwardQuestions", () => {
  it("replaces one award, carries every other stored value through as stored and removes an emptied award", () => {
    const raw = { a: ["Old?"], keep: ["K?"], odd: { not: "a list" } };
    expect(setAwardQuestions(raw, "a", ["New?"])).toEqual({ a: ["New?"], keep: ["K?"], odd: { not: "a list" } });
    expect(setAwardQuestions(raw, "a", [])).toEqual({ keep: ["K?"], odd: { not: "a list" } });
    expect(setAwardQuestions(undefined, "a", ["N?"])).toEqual({ a: ["N?"] });
    expect(raw.a).toEqual(["Old?"]);
  });
});

describe("the text box and the limits", () => {
  it("one question per line, both ways", () => {
    expect(questionsFromText("Why?\r\n\n How?  \nWhy?")).toEqual(["Why?", "How?"]);
    expect(questionsToText(["A", "B"])).toBe("A\nB");
  });
  it("a request over a limit is a problem, not a silent cut", () => {
    expect(questionsProblem(["Q"])).toBeNull();
    expect(questionsProblem([])).toBeNull();
    expect(questionsProblem("Q")).toMatch(/list/);
    expect(questionsProblem([1])).toMatch(/text/);
    expect(questionsProblem(Array.from({ length: 13 }, (_, i) => `Q${i}`))).toMatch(/at most 12/);
    expect(questionsProblem(["q".repeat(201)])).toMatch(/200/);
    expect(questionsProblem(["", " ", "Q"])).toBeNull();
  });
});

describe("who writes the questions", () => {
  it("a team admin, Team Coach and Team Mentor (primary or secondary); not Judge Awards, a granted member or a scout", () => {
    expect(canEditGuidelines({ uid: "u", isAdmin: true })).toBe(true);
    expect(canEditGuidelines({ uid: "u", primaryRole: "team-coach" })).toBe(true);
    expect(canEditGuidelines({ uid: "u", primaryRole: "match-scout", secondaryRoles: ["team-mentor"] })).toBe(true);
    expect(canEditGuidelines({ uid: "u", primaryRole: "judge-awards" })).toBe(false);
    expect(canEditGuidelines({ uid: "u", primaryRole: "match-scout" })).toBe(false);
    expect(canEditGuidelines(null)).toBe(false);
    // A granted member edits cards (canEditJudgeBook) but not the questions.
    expect(canEditJudgeBook({ uid: "g", primaryRole: "match-scout" }, ["g"])).toBe(true);
    expect(canEditGuidelines({ uid: "g", primaryRole: "match-scout" })).toBe(false);
  });
});

describe("the same limits for both programs: every configured award can hold questions", () => {
  it("award ids are valid keys for the map", () => {
    for (const program of [FRC_PROGRAM, FTC_PROGRAM]) {
      for (const group of program.judgeBook.groups) {
        for (const award of group.awards) {
          expect(award.id.length).toBeGreaterThan(0);
          expect(award.id.length).toBeLessThanOrEqual(GUIDELINE_LIMITS.awardIdLength);
          expect(award.id).not.toContain("/");
        }
      }
    }
  });
});
