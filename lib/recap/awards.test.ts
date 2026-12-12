import { describe, expect, it } from "vitest";
import {
  EMPTY_RECAP_CONFIG,
  RECAP_LIMITS,
  awardEventKeysForPerson,
  awardsForPerson,
  cleanAwardTitle,
  creditedPeople,
  isRecapDay,
  judgeWorkers,
  parseRecapConfig,
  validateRecapInput,
  type RecapAward,
  type RecapConfig,
} from "@/lib/recap/awards";

const canon = (k: string) => k.trim().toLowerCase();
const award = (over: Partial<RecapAward> = {}): RecapAward => ({ id: "a1", title: "Judges' Award", eventKey: "2026arli", judgeAwardId: null, people: [], ...over });
const config = (awards: RecapAward[], recapDates: Record<string, string> = {}): RecapConfig => ({ ...EMPTY_RECAP_CONFIG, version: 1, awards, recapDates });
const ok = (input: { awards?: unknown; recapDates?: unknown }) => {
  const r = validateRecapInput(input, canon);
  if (!r.ok) throw new Error(`${r.code}: ${r.error}`);
  return r;
};
const code = (input: { awards?: unknown; recapDates?: unknown }) => {
  const r = validateRecapInput(input, canon);
  return r.ok ? "ok" : r.code;
};

describe("isRecapDay", () => {
  it("accepts real days only", () => {
    expect(isRecapDay("2026-03-04")).toBe(true);
    expect(isRecapDay("2026-02-30")).toBe(false);
    expect(isRecapDay("2026-3-4")).toBe(false);
    expect(isRecapDay(20260304)).toBe(false);
  });
});

describe("validateRecapInput", () => {
  it("cleans titles, canonicalises the event, merges repeated people and keeps the order", () => {
    const r = ok({
      awards: [
        { id: "a1", title: "  Judges'   <b>Award</b> ", eventKey: " 2026ARLI ", judgeAwardId: "inspire", people: ["u1", "u2", "u1"] },
        { id: "a2", title: "Showcase banquet", people: ["u3"] },
      ],
      recapDates: { " 2026ARLI ": "2026-03-10" },
    });
    expect(r.awards).toEqual([
      { id: "a1", title: "Judges' b Award /b", eventKey: "2026arli", judgeAwardId: "inspire", people: ["u1", "u2"] },
      { id: "a2", title: "Showcase banquet", eventKey: null, judgeAwardId: null, people: ["u3"] },
    ]);
    expect(r.recapDates).toEqual({ "2026arli": "2026-03-10" });
  });

  it("refuses a bad shape, a repeated id, an empty title and a bad event", () => {
    expect(code({ awards: "x" })).toBe("invalid_awards");
    expect(code({ awards: [null] })).toBe("invalid_awards");
    expect(code({ awards: [{ id: "bad id", title: "T" }] })).toBe("invalid_id");
    expect(code({ awards: [{ id: "a", title: "T" }, { id: "a", title: "U" }] })).toBe("duplicate_id");
    expect(code({ awards: [{ id: "a", title: "  <> " }] })).toBe("invalid_title");
    expect(code({ awards: [{ id: "a", title: "T", eventKey: 5 }] })).toBe("invalid_event");
    expect(code({ awards: [{ id: "a", title: "T", eventKey: "   " }] })).toBe("invalid_event");
    expect(code({ awards: [{ id: "a", title: "T", eventKey: "" }, { id: "b", title: "U", eventKey: null }] })).toBe("ok");
  });

  it("an award tied to a Judge Book award needs an event", () => {
    expect(code({ awards: [{ id: "a", title: "T", judgeAwardId: "inspire" }] })).toBe("judge_award_needs_event");
    expect(code({ awards: [{ id: "a", title: "T", eventKey: "e1", judgeAwardId: "a/b" }] })).toBe("invalid_judge_award");
  });

  it("bounds the lists and the people", () => {
    const many = Array.from({ length: RECAP_LIMITS.awardsMax + 1 }, (_, i) => ({ id: `a${i}`, title: "T" }));
    expect(code({ awards: many })).toBe("too_many");
    expect(code({ awards: [{ id: "a", title: "T", people: "u1" }] })).toBe("invalid_people");
    expect(code({ awards: [{ id: "a", title: "T", people: ["u/1"] }] })).toBe("invalid_people");
    expect(code({ awards: [{ id: "a", title: "T", people: Array.from({ length: RECAP_LIMITS.peopleMax + 1 }, (_, i) => `u${i}`) }] })).toBe("too_many_people");
  });

  it("recap dates must be a map of real days", () => {
    expect(code({ awards: [], recapDates: [] })).toBe("invalid_dates");
    expect(code({ awards: [], recapDates: { e1: "2026-02-30" } })).toBe("invalid_date");
    expect(code({ awards: [], recapDates: { "  ": "2026-03-01" } })).toBe("invalid_event");
    expect(code({ awards: [], recapDates: Object.fromEntries(Array.from({ length: RECAP_LIMITS.datesMax + 1 }, (_, i) => [`e${i}`, "2026-03-01"])) })).toBe("too_many_dates");
    expect(ok({ awards: [] }).recapDates).toEqual({});
  });
});

describe("parseRecapConfig", () => {
  it("is lenient: a bad award or date is dropped, never thrown", () => {
    const parsed = parseRecapConfig(
      {
        version: 3,
        awards: [award(), { id: "x" }, null, award({ id: "a1", title: "Repeat" }), { id: "a3", title: "Banquet", eventKey: "", judgeAwardId: "inspire", people: ["u1", 7, "u1"] }],
        recapDates: { E1: "2026-03-01", e2: "nope" },
        updatedAt: 5,
        updatedBy: "u9",
      },
      canon,
    );
    expect(parsed.version).toBe(3);
    expect(parsed.awards.map((a) => a.id)).toEqual(["a1", "a3"]);
    // No event, so a Judge Book tie is dropped; repeated and non-string people are dropped.
    expect(parsed.awards[1]).toEqual({ id: "a3", title: "Banquet", eventKey: null, judgeAwardId: null, people: ["u1"] });
    expect(parsed.recapDates).toEqual({ e1: "2026-03-01" });
    expect(parsed.updatedBy).toBe("u9");
    expect(parseRecapConfig("nope")).toBe(EMPTY_RECAP_CONFIG);
  });
});

describe("who an award is credited to", () => {
  const card = (over: Partial<{ awards: string[]; createdByUid: string; updatedByUid: string; createdAt: number; updatedAt: number }>) => ({ awards: ["inspire"], createdByUid: "w1", updatedByUid: "w1", createdAt: 100, updatedAt: 100, ...over });
  const inWindow = (ms: number) => ms >= 100 && ms <= 200;

  it("derives the writers and the editors of the cards filed under the award inside the window", () => {
    const cards = [
      card({}),
      card({ createdByUid: "w2", updatedByUid: "w3", updatedAt: 150 }),
      card({ createdByUid: "w4", updatedByUid: "w4", createdAt: 500, updatedAt: 500 }),
      card({ awards: ["other"], createdByUid: "w5", updatedByUid: "w5" }),
      card({ createdByUid: "w6", updatedByUid: "w7", createdAt: 100, updatedAt: 900 }),
    ];
    expect(judgeWorkers(cards, "inspire", inWindow)).toEqual(["w1", "w2", "w3", "w6"]);
    expect(judgeWorkers(cards, "none", inWindow)).toEqual([]);
  });

  it("a manual list replaces the derived one; an empty manual list falls back to it", () => {
    expect(creditedPeople(award({ people: ["u1"] }), ["w1", "w2"])).toEqual(["u1"]);
    expect(creditedPeople(award({ people: [] }), ["w1", "w2", "w1"])).toEqual(["w1", "w2"]);
  });

  it("awardsForPerson lists only that person's awards at that event; a banquet award (no event) never appears", () => {
    const cfg = config([
      award({ id: "a1", title: "Manual", people: ["me"] }),
      award({ id: "a2", title: "Derived", judgeAwardId: "inspire" }),
      award({ id: "a3", title: "Elsewhere", eventKey: "2026other", people: ["me"] }),
      award({ id: "a4", title: "Banquet", eventKey: null, people: ["me"] }),
      award({ id: "a5", title: "Not me", people: ["someone"] }),
    ]);
    const derivedFor = (a: RecapAward) => (a.id === "a2" ? ["me"] : []);
    expect(awardsForPerson({ config: cfg, uid: "me", eventKey: "2026arli", canon, derivedFor })).toEqual([{ title: "Manual" }, { title: "Derived" }]);
    expect(awardsForPerson({ config: cfg, uid: "me", eventKey: "2026other", canon, derivedFor })).toEqual([{ title: "Elsewhere" }]);
    expect(awardEventKeysForPerson({ config: cfg, uid: "me", derivedFor }).sort()).toEqual(["2026arli", "2026other"]);
    expect(awardEventKeysForPerson({ config: cfg, uid: "nobody", derivedFor })).toEqual([]);
  });

  it("title cleaning cuts to the limit", () => {
    expect(cleanAwardTitle("x".repeat(500))).toHaveLength(RECAP_LIMITS.titleMax);
  });
});

describe("recap seasons (owner follow-up to T-203)", () => {
  const id = (k: string) => k;
  it("validates season ends and prescouting games against the program's games", () => {
    const ok = validateRecapInput({ awards: [], seasons: { rebuilt: { end: "2026-05-10", prescout: ["reefscape", "reefscape"] }, reefscape: { end: "", prescout: [] } } }, id, ["rebuilt", "reefscape"]);
    expect(ok).toEqual({ ok: true, awards: [], recapDates: {}, seasons: { rebuilt: { end: "2026-05-10", prescout: ["reefscape"] } } });
    expect(validateRecapInput({ awards: [], seasons: { nope: { end: "2026-05-10" } } }, id, ["rebuilt"])).toMatchObject({ ok: false, code: "invalid_season" });
    expect(validateRecapInput({ awards: [], seasons: { rebuilt: { prescout: ["rebuilt"] } } }, id, ["rebuilt"])).toMatchObject({ ok: false, code: "invalid_prescout" });
    expect(validateRecapInput({ awards: [], seasons: { rebuilt: { end: "2026-02-30" } } }, id, ["rebuilt"])).toMatchObject({ ok: false, code: "invalid_date" });
  });
  it("reads stored seasons leniently", () => {
    const config = parseRecapConfig({ seasons: { rebuilt: { end: "2026-05-10", prescout: ["reefscape", "rebuilt", 4] }, "Bad/Id": { end: "2026-01-01" }, empty: { end: "x" } } });
    expect(config.seasons).toEqual({ rebuilt: { end: "2026-05-10", prescout: ["reefscape"] } });
  });
});
