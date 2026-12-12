import { describe, expect, it } from "vitest";
import {
  DEFAULT_SHOWCASE_WEIGHTS,
  EMPTY_SHOWCASE_SETTINGS,
  isRecommender,
  isSeasonId,
  parseShowcaseSettings,
  recommendableMembers,
  showcaseFor,
  showcaseLeaders,
  validateRecommendationInput,
  validateShowcaseInput,
  type ShowcaseCandidate,
  type ShowcaseMember,
  type ShowcaseSettings,
} from "@/lib/achievements/showcase";

// T-046: mentor recommendations (a bonus on the score) and the season-winner leaders. The pure logic only; the server route has its own test.

const cand = (uid: string, over: Partial<ShowcaseCandidate> = {}): ShowcaseCandidate => ({ uid, trialAccuracy: null, competitiveAccuracy: null, eventAccuracy: null, practiceSessions: 0, eventForms: 0, ...over });
const member = (uid: string, primaryRole: ShowcaseMember["primaryRole"] = "match-scout"): ShowcaseMember => ({ uid, primaryRole });
const settings = (over: Partial<ShowcaseSettings> = {}): ShowcaseSettings => ({ ...EMPTY_SHOWCASE_SETTINGS, ...over });
/** Only Trial accuracy counts, so the scores in these tests are easy to read. */
const trialOnly = { ...DEFAULT_SHOWCASE_WEIGHTS, competitiveAccuracy: 0, eventAccuracy: 0, practiceSessions: 0, eventForms: 0 };

describe("recommenders", () => {
  it("by default Lead Strategist, Team Coach and Team Mentor may recommend; a Match Scout may not", () => {
    for (const role of ["lead-strategist", "team-coach", "team-mentor"] as const) expect(isRecommender(member("x", role), EMPTY_SHOWCASE_SETTINGS)).toBe(true);
    expect(isRecommender(member("a"), EMPTY_SHOWCASE_SETTINGS)).toBe(false);
  });
  it("the roles and the named members are editable, and an empty role list is allowed", () => {
    const s = settings({ recommenderRoles: [], recommenderUids: ["a"] });
    expect(isRecommender(member("a"), s)).toBe(true);
    expect(isRecommender(member("x", "team-coach"), s)).toBe(false);
  });
  it("a recommender may pick eligible members other than themselves", () => {
    const members = [member("a"), member("b"), member("c", "team-coach"), member("m", "team-mentor")];
    expect(recommendableMembers("m", members, EMPTY_SHOWCASE_SETTINGS).map((x) => x.uid)).toEqual(["a", "b"]);
    expect(recommendableMembers("a", members, settings({ includeUids: ["m"] })).map((x) => x.uid)).toEqual(["b", "m"]);
  });
});

describe("recommendation settings", () => {
  const ok = { eligibleRoles: ["match-scout"], includeUids: [], excludeUids: [], weights: DEFAULT_SHOWCASE_WEIGHTS, minSessions: 3 };
  it("a document from before recommendations reads with the defaults", () => {
    const parsed = parseShowcaseSettings({ version: 2, eligibleRoles: ["match-scout"], minSessions: 3 });
    expect(parsed.recommenderRoles).toEqual(["lead-strategist", "team-coach", "team-mentor"]);
    expect(parsed.recommenderUids).toEqual([]);
    expect(parsed.recommendationBonus).toBe(10);
  });
  it("a stored bonus and recommender list are read; a bad bonus falls back to the default", () => {
    const parsed = parseShowcaseSettings({ recommenderRoles: ["team-coach", "nonsense"], recommenderUids: ["u1", "u1", ""], recommendationBonus: 25 });
    expect(parsed.recommenderRoles).toEqual(["team-coach"]);
    expect(parsed.recommenderUids).toEqual(["u1"]);
    expect(parsed.recommendationBonus).toBe(25);
    expect(parseShowcaseSettings({ recommendationBonus: -1 }).recommendationBonus).toBe(10);
    expect(parseShowcaseSettings({ recommendationBonus: 999 }).recommendationBonus).toBe(10);
  });
  it("a submission without the new fields takes the defaults; with them it is validated", () => {
    expect(validateShowcaseInput(ok)).toMatchObject({ ok: true, recommenderRoles: ["lead-strategist", "team-coach", "team-mentor"], recommenderUids: [], recommendationBonus: 10 });
    expect(validateShowcaseInput({ ...ok, recommenderRoles: [], recommenderUids: ["u", "u"], recommendationBonus: 0 })).toMatchObject({ ok: true, recommenderRoles: [], recommenderUids: ["u"], recommendationBonus: 0 });
    for (const bad of [{ recommenderRoles: ["nope"] }, { recommenderRoles: "team-coach" }, { recommenderUids: [1] }, { recommendationBonus: -1 }, { recommendationBonus: 51 }, { recommendationBonus: "10" }]) {
      expect(validateShowcaseInput({ ...ok, ...bad })).toMatchObject({ ok: false });
    }
  });
  it("T-234: related games read leniently (none by default); a submission without them keeps the stored list", () => {
    expect(parseShowcaseSettings({}).relatedGames).toEqual([]);
    expect(parseShowcaseSettings({ relatedGames: ["charged_up", "charged_up", "bad id!", 3] }).relatedGames).toEqual(["charged_up"]);
    const left = validateShowcaseInput(ok);
    expect(left.ok && "relatedGames" in left).toBe(false);
    expect(validateShowcaseInput({ ...ok, relatedGames: ["charged_up", "charged_up"] })).toMatchObject({ ok: true, relatedGames: ["charged_up"] });
    expect(validateShowcaseInput({ ...ok, relatedGames: [] })).toMatchObject({ ok: true, relatedGames: [] });
    for (const bad of [{ relatedGames: "charged_up" }, { relatedGames: ["bad id!"] }, { relatedGames: Array.from({ length: 21 }, (_, i) => `g${i}`) }]) {
      expect(validateShowcaseInput({ ...ok, ...bad })).toMatchObject({ ok: false });
    }
  });
});

describe("the recommendation bonus in the score", () => {
  const members = [member("a"), member("b"), member("c")];
  const candidates = [cand("a", { trialAccuracy: 90, practiceSessions: 5 }), cand("b", { trialAccuracy: 80, practiceSessions: 5 }), cand("c", { trialAccuracy: 70, practiceSessions: 2 })];
  const s = settings({ weights: trialOnly });
  it("adds the bonus on top of the 0-100 score, once, and marks the standing as recommended", () => {
    // a scores 100 (best Trial accuracy), b scores 80 / 90 * 100 = 88.9; recommended b gets +10 = 98.9 and is still behind a.
    expect(showcaseFor("b", members, candidates, s, new Set(["b"]))).toEqual({ status: "ranked", rank: 2, of: 2, score: 98.9, recommended: true });
    // a bigger bonus lifts b over a.
    expect(showcaseFor("b", members, candidates, settings({ weights: trialOnly, recommendationBonus: 20 }), new Set(["b"]))).toMatchObject({ rank: 1, score: 108.9, recommended: true });
    expect(showcaseFor("a", members, candidates, settings({ weights: trialOnly, recommendationBonus: 20 }), new Set(["b"]))).toMatchObject({ rank: 2, score: 100 });
  });
  it("costs nothing when nobody is recommended or the bonus is 0, and the standing carries no recommended mark", () => {
    const none = showcaseFor("b", members, candidates, s);
    expect(none).toEqual({ status: "ranked", rank: 2, of: 2, score: 88.9 });
    expect(showcaseFor("b", members, candidates, settings({ weights: trialOnly, recommendationBonus: 0 }), new Set(["b"]))).toEqual(none);
  });
  it("never ranks a scout under the minimum sessions, and an ineligible scout's recommendation counts for nothing", () => {
    expect(showcaseFor("c", members, candidates, s, new Set(["c"]))).toMatchObject({ status: "needs-sessions", sessions: 2, needed: 3 });
    const withoutB = settings({ weights: trialOnly, excludeUids: ["b"] });
    expect(showcaseFor("a", members, candidates, withoutB, new Set(["b"]))).toEqual({ status: "ranked", rank: 1, of: 1, score: 100 });
  });
});

describe("showcaseLeaders (the season-winner record)", () => {
  const members = [member("a"), member("b"), member("c"), member("lead", "team-coach")];
  const w = settings({ weights: trialOnly });
  it("returns the top scout and the score, only among eligible ranked scouts", () => {
    const candidates = [cand("a", { trialAccuracy: 90, practiceSessions: 5 }), cand("b", { trialAccuracy: 80, practiceSessions: 5 }), cand("lead", { trialAccuracy: 100, practiceSessions: 9 })];
    expect(showcaseLeaders(members, candidates, w)).toEqual({ uids: ["a"], score: 100 });
  });
  it("a recommendation bonus can change who leads", () => {
    const candidates = [cand("a", { trialAccuracy: 90, practiceSessions: 5 }), cand("b", { trialAccuracy: 80, practiceSessions: 5 })];
    expect(showcaseLeaders(members, candidates, settings({ weights: trialOnly, recommendationBonus: 20 }), new Set(["b"]))).toEqual({ uids: ["b"], score: 108.9 });
  });
  it("a tie lists everyone who shares the top score, and nobody ranked gives null", () => {
    const tied = [cand("a", { trialAccuracy: 90, practiceSessions: 5 }), cand("b", { trialAccuracy: 90, practiceSessions: 5 })];
    expect(showcaseLeaders(members, tied, w)?.uids.sort()).toEqual(["a", "b"]);
    expect(showcaseLeaders(members, [cand("a", { trialAccuracy: 90, practiceSessions: 1 })], w)).toBeNull();
    expect(showcaseLeaders([], [], w)).toBeNull();
  });
});

describe("validateRecommendationInput", () => {
  it("accepts up to 3 distinct scouts, none of them the recommender; an empty list clears", () => {
    expect(validateRecommendationInput("m", ["a", "b", "a"])).toEqual({ ok: true, scoutUids: ["a", "b"] });
    expect(validateRecommendationInput("m", [])).toEqual({ ok: true, scoutUids: [] });
    expect(validateRecommendationInput("m", ["a", "b", "c", "d"])).toMatchObject({ ok: false, code: "too_many" });
    expect(validateRecommendationInput("m", ["m"])).toMatchObject({ ok: false, code: "self" });
    expect(validateRecommendationInput("m", "a")).toMatchObject({ ok: false, code: "invalid_scouts" });
    expect(validateRecommendationInput("m", [1])).toMatchObject({ ok: false, code: "invalid_scouts" });
  });
  it("a season id is a short word of letters, digits, dashes and underscores", () => {
    expect(isSeasonId("rebuilt")).toBe(true);
    expect(isSeasonId("biobuzz-2026")).toBe(true);
    for (const bad of ["", "a/b", "a b", "x".repeat(41), 5, null]) expect(isSeasonId(bad)).toBe(false);
  });
});
