import { describe, expect, it } from "vitest";
import { EMPTY_RECAP_CONFIG, RECAP_LIMITS, validateRecapInput } from "@/lib/recap/awards";
import { blankAward, draftFromConfig, draftProblems, draftToPayload, eventChoices, newAwardId, togglePerson } from "@/lib/recap/awards-draft";

describe("recap draft", () => {
  it("round-trips a config through the editor's working copy", () => {
    const config = { ...EMPTY_RECAP_CONFIG, version: 2, awards: [{ id: "a1", title: "Inspire", eventKey: "2026miket", judgeAwardId: "inspire", people: ["u1"] }, { id: "a2", title: "Banquet", eventKey: null, judgeAwardId: null, people: [] }], recapDates: { "2026miket": "2026-03-10" } };
    const draft = draftFromConfig(config);
    expect(draft.awards[1]).toMatchObject({ eventKey: "", judgeAwardId: "" });
    const payload = draftToPayload(draft);
    expect(payload.awards).toEqual(config.awards);
    expect(payload.recapDates).toEqual(config.recapDates);
  });

  it("drops a Judge Book tie that has no event, empty date rows, repeated people, and keeps the last date per event", () => {
    const payload = draftToPayload({
      awards: [{ id: "a1", title: " T ", eventKey: "", judgeAwardId: "inspire", people: ["u1", "u1"] }],
      dates: [{ eventKey: "e1", date: "2026-03-01" }, { eventKey: "", date: "" }, { eventKey: "e1", date: "2026-03-02" }],
    });
    expect(payload.awards).toEqual([{ id: "a1", title: "T", eventKey: null, judgeAwardId: null, people: ["u1"] }]);
    expect(payload.recapDates).toEqual({ e1: "2026-03-02" });
  });

  it("names what stops a save", () => {
    expect(draftProblems({ awards: [blankAward("a1")], dates: [] })).toEqual(["Every award needs a title."]);
    expect(draftProblems({ awards: [], dates: [{ eventKey: "e1", date: "" }] })).toEqual(["Pick both an event and a day for each recap date, or remove the row."]);
    expect(draftProblems({ awards: [], dates: [{ eventKey: "e1", date: "2026-02-30" }] })).toEqual(["A recap date must be a real day."]);
    expect(draftProblems({ awards: [{ ...blankAward("a1"), title: "T" }], dates: [{ eventKey: "", date: "" }] })).toEqual([]);
  });

  it("makes ids and a payload the route accepts", () => {
    const ids = new Set(Array.from({ length: 50 }, () => newAwardId()));
    expect(ids.size).toBeGreaterThan(40);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9_-]{1,40}$/);
    expect(newAwardId(1, () => 0.5).length).toBeLessThanOrEqual(RECAP_LIMITS.idMax);
    const payload = draftToPayload({ awards: [{ ...blankAward(), title: "Award", eventKey: "2026miket" }], dates: [{ eventKey: "2026miket", date: "2026-03-10" }] });
    expect(validateRecapInput(payload, (k) => k).ok).toBe(true);
  });

  it("toggles a person and lists events once, adding any the app no longer knows", () => {
    expect(togglePerson(["a"], "b")).toEqual(["a", "b"]);
    expect(togglePerson(["a", "b"], "a")).toEqual(["b"]);
    const draft = { awards: [{ ...blankAward("a1"), eventKey: "old" }, { ...blankAward("a2"), eventKey: "e1" }], dates: [{ eventKey: "old", date: "" }] };
    expect(eventChoices([{ key: "e1", name: "One" }], draft, (k) => `Name ${k}`)).toEqual([{ key: "e1", name: "One" }, { key: "old", name: "Name old" }]);
  });
});
