import { describe, expect, it } from "vitest";
import { EMPTY_RECAP_CONFIG, RECAP_LIMITS, validateRecapInput } from "@/lib/recap/awards";
import { blankAward, draftFromConfig, draftProblems, draftToPayload, eventChoices, newAwardId, toggleGame, togglePerson } from "@/lib/recap/awards-draft";

describe("recap draft", () => {
  it("round-trips a config through the editor's working copy", () => {
    const config = { ...EMPTY_RECAP_CONFIG, version: 2, awards: [{ id: "a1", title: "Inspire", eventKey: "2026miket", judgeAwardId: "inspire", people: ["u1"] }, { id: "a2", title: "Banquet", eventKey: null, judgeAwardId: null, people: [] }], seasons: { rebuilt: { end: "2026-05-10", prescout: ["reefscape"] } } };
    const draft = draftFromConfig(config);
    expect(draft.awards[1]).toMatchObject({ eventKey: "", judgeAwardId: "" });
    const payload = draftToPayload(draft);
    expect(payload.awards).toEqual(config.awards);
    expect(payload.seasons).toEqual(config.seasons);
    expect(payload.recapDates).toEqual({});
  });

  it("drops a Judge Book tie that has no event, empty season rows, repeated people and a game listed as its own prescouting", () => {
    const payload = draftToPayload({
      awards: [{ id: "a1", title: " T ", eventKey: "", judgeAwardId: "inspire", people: ["u1", "u1"] }],
      seasons: { rebuilt: { end: "", prescout: ["reefscape", "reefscape", "rebuilt"] }, reefscape: { end: "", prescout: [] }, biocore: { end: "2027-04-30", prescout: [] } },
    });
    expect(payload.awards).toEqual([{ id: "a1", title: "T", eventKey: null, judgeAwardId: null, people: ["u1"] }]);
    expect(payload.seasons).toEqual({ rebuilt: { end: null, prescout: ["reefscape"] }, biocore: { end: "2027-04-30", prescout: [] } });
  });

  it("names what stops a save", () => {
    expect(draftProblems({ awards: [blankAward("a1")], seasons: {} })).toEqual(["Every award needs a title."]);
    expect(draftProblems({ awards: [], seasons: { rebuilt: { end: "2026-02-30", prescout: [] } } })).toEqual(["A season end must be a real day."]);
    expect(draftProblems({ awards: [{ ...blankAward("a1"), title: "T" }], seasons: { rebuilt: { end: "", prescout: [] } } })).toEqual([]);
  });

  it("makes ids and a payload the route accepts", () => {
    const ids = new Set(Array.from({ length: 50 }, () => newAwardId()));
    expect(ids.size).toBeGreaterThan(40);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{1,40}$/);
    expect(newAwardId(1, () => 0.5).length).toBeLessThanOrEqual(RECAP_LIMITS.idMax);
    const payload = draftToPayload({ awards: [{ ...blankAward(), title: "Award", eventKey: "2026miket" }], seasons: { rebuilt: { end: "2026-05-10", prescout: ["reefscape"] } } });
    expect(validateRecapInput(payload, (k) => k, ["rebuilt", "reefscape"]).ok).toBe(true);
  });

  it("toggles a person and lists events once, adding any the app no longer knows", () => {
    expect(togglePerson(["a"], "b")).toEqual(["a", "b"]);
    expect(togglePerson(["a", "b"], "a")).toEqual(["b"]);
    expect(toggleGame(["reefscape"], "chargedup")).toEqual(["reefscape", "chargedup"]);
    expect(toggleGame(["reefscape"], "reefscape")).toEqual([]);
    const draft = { awards: [{ ...blankAward("a1"), eventKey: "old" }, { ...blankAward("a2"), eventKey: "e1" }], seasons: {} };
    expect(eventChoices([{ key: "e1", name: "One" }], draft, (k) => `Name ${k}`)).toEqual([{ key: "e1", name: "One" }, { key: "old", name: "Name old" }]);
  });
});
