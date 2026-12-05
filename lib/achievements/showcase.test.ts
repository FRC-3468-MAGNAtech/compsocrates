import { describe, expect, it } from "vitest";
import { DEFAULT_SHOWCASE_WEIGHTS, EMPTY_SHOWCASE_SETTINGS, isEligible, parseShowcaseSettings, scoreCandidates, showcaseFor, validateShowcaseInput, type ShowcaseCandidate, type ShowcaseMember, type ShowcaseSettings } from "@/lib/achievements/showcase";

const cand = (uid: string, over: Partial<ShowcaseCandidate> = {}): ShowcaseCandidate => ({ uid, trialAccuracy: null, competitiveAccuracy: null, eventAccuracy: null, practiceSessions: 0, eventForms: 0, ...over });
const member = (uid: string, primaryRole: ShowcaseMember["primaryRole"] = "match-scout"): ShowcaseMember => ({ uid, primaryRole });
const settings = (over: Partial<ShowcaseSettings> = {}): ShowcaseSettings => ({ ...EMPTY_SHOWCASE_SETTINGS, ...over });

describe("eligibility", () => {
  it("by default only a Match Scout (primary role) may win", () => {
    expect(isEligible(member("a"), EMPTY_SHOWCASE_SETTINGS)).toBe(true);
    expect(isEligible(member("b", "lead-scout"), EMPTY_SHOWCASE_SETTINGS)).toBe(false);
    expect(isEligible(member("c", "team-coach"), EMPTY_SHOWCASE_SETTINGS)).toBe(false);
  });
  it("an admin can add a person whatever their role and remove one whatever their role; removal wins", () => {
    expect(isEligible(member("b", "lead-scout"), settings({ includeUids: ["b"] }))).toBe(true);
    expect(isEligible(member("a"), settings({ excludeUids: ["a"] }))).toBe(false);
    expect(isEligible(member("a"), settings({ includeUids: ["a"], excludeUids: ["a"] }))).toBe(false);
  });
  it("the roles that may win are editable", () => {
    expect(isEligible(member("b", "pit-scout"), settings({ eligibleRoles: ["match-scout", "pit-scout"] }))).toBe(true);
  });
});

describe("scoreCandidates", () => {
  const w = DEFAULT_SHOWCASE_WEIGHTS;
  it("scales each input against the best eligible scout, so the top scout on everything scores 100", () => {
    const top = cand("a", { trialAccuracy: 90, competitiveAccuracy: 80, eventAccuracy: 70, practiceSessions: 10, eventForms: 20 });
    const half = cand("b", { trialAccuracy: 45, competitiveAccuracy: 40, eventAccuracy: 35, practiceSessions: 5, eventForms: 10 });
    const s = scoreCandidates([top, half], w, 0);
    expect(s.get("a")).toBe(100);
    expect(s.get("b")).toBe(50);
  });
  it("an input nobody has yet (the real-event ones before competition) drops out and the rest are renormalized", () => {
    const a = cand("a", { trialAccuracy: 90, competitiveAccuracy: 90, practiceSessions: 10 });
    const b = cand("b", { trialAccuracy: 45, competitiveAccuracy: 45, practiceSessions: 5 });
    const s = scoreCandidates([a, b], w, 0);
    expect(s.get("a")).toBe(100);
    expect(s.get("b")).toBe(50);
  });
  it("a scout with no value for an input that others have scores 0 on it", () => {
    const a = cand("a", { trialAccuracy: 100, practiceSessions: 4 });
    const b = cand("b", { practiceSessions: 4 });
    const s = scoreCandidates([a, b], { ...w, practiceSessions: 0 }, 0);
    expect(s.get("a")).toBe(100);
    expect(s.get("b")).toBe(0);
  });
  it("a scout below the minimum sessions is not scored", () => {
    const s = scoreCandidates([cand("a", { trialAccuracy: 90, practiceSessions: 2 }), cand("b", { trialAccuracy: 80, practiceSessions: 3 })], w, 3);
    expect(s.get("a")).toBeNull();
    expect(s.get("b")).toBe(100);
  });
  it("a weight of 0 turns an input off, and no data at all scores nobody", () => {
    const a = cand("a", { trialAccuracy: 90, competitiveAccuracy: 10, practiceSessions: 3 });
    const b = cand("b", { trialAccuracy: 90, competitiveAccuracy: 90, practiceSessions: 3 });
    const off = scoreCandidates([a, b], { ...w, competitiveAccuracy: 0, practiceSessions: 0, eventForms: 0, eventAccuracy: 0 }, 0);
    expect(off.get("a")).toBe(off.get("b"));
    expect([...scoreCandidates([cand("c")], w, 0).values()]).toEqual([null]);
  });
});

describe("showcaseFor: a person is handed only their own standing", () => {
  const members = [member("a"), member("b"), member("c"), member("lead", "lead-scout")];
  const candidates = [
    cand("a", { trialAccuracy: 95, practiceSessions: 8 }),
    cand("b", { trialAccuracy: 80, practiceSessions: 8 }),
    cand("c", { trialAccuracy: 40, practiceSessions: 1 }),
    cand("lead", { trialAccuracy: 100, practiceSessions: 30 }),
  ];
  it("ranks within the eligible scouts: an ineligible lead scout does not raise the bar or take a place", () => {
    const a = showcaseFor("a", members, candidates, EMPTY_SHOWCASE_SETTINGS);
    const b = showcaseFor("b", members, candidates, EMPTY_SHOWCASE_SETTINGS);
    expect(a).toMatchObject({ status: "ranked", rank: 1, of: 2 });
    expect(b).toMatchObject({ status: "ranked", rank: 2, of: 2 });
  });
  it("an ineligible person has no standing; a scout under the minimum is told how many they need", () => {
    expect(showcaseFor("lead", members, candidates, EMPTY_SHOWCASE_SETTINGS)).toEqual({ status: "not-eligible" });
    expect(showcaseFor("ghost", members, candidates, EMPTY_SHOWCASE_SETTINGS)).toEqual({ status: "not-eligible" });
    expect(showcaseFor("c", members, candidates, EMPTY_SHOWCASE_SETTINGS)).toEqual({ status: "needs-sessions", sessions: 1, needed: 3 });
  });
  it("a scout with no data at all is told they need sessions, not ranked last", () => {
    expect(showcaseFor("a", members, [], EMPTY_SHOWCASE_SETTINGS)).toEqual({ status: "needs-sessions", sessions: 0, needed: 3 });
  });
  it("ties share a rank", () => {
    const tie = [cand("a", { trialAccuracy: 90, practiceSessions: 5 }), cand("b", { trialAccuracy: 90, practiceSessions: 5 }), cand("c", { trialAccuracy: 45, practiceSessions: 5 })];
    expect(showcaseFor("a", members, tie, EMPTY_SHOWCASE_SETTINGS)).toMatchObject({ rank: 1, of: 3 });
    expect(showcaseFor("b", members, tie, EMPTY_SHOWCASE_SETTINGS)).toMatchObject({ rank: 1, of: 3 });
    expect(showcaseFor("c", members, tie, EMPTY_SHOWCASE_SETTINGS)).toMatchObject({ rank: 3, of: 3 });
  });
  it("the standing carries no other person's score, name or id", () => {
    const standing = showcaseFor("b", members, candidates, EMPTY_SHOWCASE_SETTINGS);
    expect(Object.keys(standing).sort()).toEqual(["of", "rank", "score", "status"]);
  });
  it("adding a lead scout to the eligible list puts them in the ranking", () => {
    const s = showcaseFor("lead", members, candidates, settings({ includeUids: ["lead"] }));
    expect(s).toMatchObject({ status: "ranked", rank: 1, of: 3 });
  });
});

describe("the stored settings", () => {
  it("a missing or broken document is the default (Match Scout only, weights summing to 100, 3 sessions)", () => {
    expect(parseShowcaseSettings(null)).toEqual(EMPTY_SHOWCASE_SETTINGS);
    expect(parseShowcaseSettings("x")).toEqual(EMPTY_SHOWCASE_SETTINGS);
    expect(Object.values(DEFAULT_SHOWCASE_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });
  it("is lenient about a bad part and keeps the good ones", () => {
    const s = parseShowcaseSettings({ version: 4, eligibleRoles: ["match-scout", "nonsense", "pit-scout"], includeUids: ["u1", 5, "u1"], weights: { trialAccuracy: 40, eventForms: -5, eventAccuracy: "x" }, minSessions: 7 });
    expect(s.version).toBe(4);
    expect(s.eligibleRoles).toEqual(["match-scout", "pit-scout"]);
    expect(s.includeUids).toEqual(["u1"]);
    expect(s.weights.trialAccuracy).toBe(40);
    expect(s.weights.eventForms).toBe(DEFAULT_SHOWCASE_WEIGHTS.eventForms);
    expect(s.minSessions).toBe(7);
  });
  it("an empty role list falls back to Match Scout rather than making nobody eligible", () => {
    expect(parseShowcaseSettings({ eligibleRoles: [] }).eligibleRoles).toEqual(["match-scout"]);
  });
});

describe("validateShowcaseInput (what the route accepts)", () => {
  const ok = { eligibleRoles: ["match-scout"], includeUids: ["u1"], excludeUids: [], weights: DEFAULT_SHOWCASE_WEIGHTS, minSessions: 3 };
  it("accepts a good submission and drops an include that is also excluded", () => {
    expect(validateShowcaseInput(ok)).toMatchObject({ ok: true, includeUids: ["u1"] });
    expect(validateShowcaseInput({ ...ok, excludeUids: ["u1"] })).toMatchObject({ ok: true, includeUids: [], excludeUids: ["u1"] });
  });
  it.each([
    [{ ...ok, eligibleRoles: [] }, "invalid_roles"],
    [{ ...ok, eligibleRoles: ["wizard"] }, "invalid_roles"],
    [{ ...ok, includeUids: "u1" }, "invalid_include"],
    [{ ...ok, excludeUids: [1] }, "invalid_exclude"],
    [{ ...ok, weights: { ...DEFAULT_SHOWCASE_WEIGHTS, trialAccuracy: -1 } }, "invalid_weights"],
    [{ ...ok, weights: { ...DEFAULT_SHOWCASE_WEIGHTS, trialAccuracy: 101 } }, "invalid_weights"],
    [{ ...ok, weights: { trialAccuracy: 1 } }, "invalid_weights"],
    [{ ...ok, weights: { trialAccuracy: 0, competitiveAccuracy: 0, eventAccuracy: 0, practiceSessions: 0, eventForms: 0 } }, "invalid_weights"],
    [{ ...ok, minSessions: 1.5 }, "invalid_min_sessions"],
    [{ ...ok, minSessions: 99 }, "invalid_min_sessions"],
  ])("rejects %j", (input, code) => {
    expect(validateShowcaseInput(input)).toMatchObject({ ok: false, code });
  });
});
