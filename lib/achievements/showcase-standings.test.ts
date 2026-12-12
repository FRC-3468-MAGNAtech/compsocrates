import { describe, expect, it } from "vitest";
import { EMPTY_SHOWCASE_SETTINGS, showcaseFor, showcaseStandings, type ShowcaseCandidate, type ShowcaseMember, type ShowcaseSettings } from "@/lib/achievements/showcase";

const cand = (uid: string, over: Partial<ShowcaseCandidate> = {}): ShowcaseCandidate => ({ uid, trialAccuracy: null, competitiveAccuracy: null, eventAccuracy: null, practiceSessions: 0, eventForms: 0, ...over });
const member = (uid: string, primaryRole: ShowcaseMember["primaryRole"] = "match-scout"): ShowcaseMember => ({ uid, primaryRole });
const settings = (over: Partial<ShowcaseSettings> = {}): ShowcaseSettings => ({ ...EMPTY_SHOWCASE_SETTINGS, ...over });

describe("showcaseStandings (T-231): the staff list of every eligible scout", () => {
  const members = [member("a"), member("b"), member("c"), member("d"), member("lead", "lead-strategist")];
  const candidates = [
    cand("a", { trialAccuracy: 90, practiceSessions: 5 }),
    cand("b", { trialAccuracy: 70, practiceSessions: 5 }),
    cand("c", { trialAccuracy: 95, practiceSessions: 1 }),
    cand("lead", { trialAccuracy: 99, practiceSessions: 9 }),
  ];

  it("ranks the ranked scouts first, then the ones short of the minimum (most sessions first); ineligible members are left out", () => {
    const rows = showcaseStandings(members, candidates, settings({ minSessions: 3 }));
    expect(rows.map((r) => r.uid)).toEqual(["a", "b", "c", "d"]);
    expect(rows[0]).toMatchObject({ status: "ranked", rank: 1 });
    expect(rows[1]).toMatchObject({ status: "ranked", rank: 2 });
    expect(rows[2]).toEqual({ uid: "c", status: "needs-sessions", sessions: 1, needed: 3 });
    expect(rows[3]).toEqual({ uid: "d", status: "needs-sessions", sessions: 0, needed: 3 });
  });

  it("gives each scout the same rank and score that scout sees for themself", () => {
    const s = settings({ minSessions: 3, recommendationBonus: 5 });
    const recommended = new Set(["b"]);
    for (const row of showcaseStandings(members, candidates, s, recommended)) {
      const own = showcaseFor(row.uid, members, candidates, s, recommended);
      if (row.status === "ranked") expect(own).toMatchObject({ status: "ranked", rank: row.rank, score: row.score });
      else expect(own.status).toBe("needs-sessions");
    }
  });

  it("marks a recommended scout and lets tied scores share a rank", () => {
    const tied = [cand("a", { trialAccuracy: 80, practiceSessions: 4 }), cand("b", { trialAccuracy: 80, practiceSessions: 4 })];
    const rows = showcaseStandings([member("a"), member("b")], tied, settings({ minSessions: 3 }));
    expect(rows.map((r) => (r.status === "ranked" ? r.rank : null))).toEqual([1, 1]);
    const rec = showcaseStandings([member("a"), member("b")], tied, settings({ minSessions: 3, recommendationBonus: 5 }), new Set(["b"]));
    expect(rec[0]).toMatchObject({ uid: "b", rank: 1, recommended: true });
    expect(rec[1]).toMatchObject({ uid: "a", rank: 2, recommended: false });
  });
});
