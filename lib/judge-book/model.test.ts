import { describe, expect, it } from "vitest";
import { FRC_PROGRAM } from "@/config/programs/frc";
import { FTC_PROGRAM } from "@/config/programs/ftc";
import {
  ALL_AWARDS,
  awardFilterValue,
  awardLabel,
  filterAwardLayout,
  filterCardsByAward,
  parseAwardFilter,
  awardListProblems,
  cardToDraft,
  layoutByAward,
  normalizeAwards,
  addCardsToRaw,
  buildCardPatch,
  buildNewCards,
  canEditJudgeBook,
  cardFromLegacyDoc,
  cardsFromTeamDoc,
  cleanDrafts,
  judgeBookEditGrants,
  newJudgeBookId,
  normalizeJudgeBookCard,
  parseCsvDrafts,
  parseMultiDraft,
  removeCardFromRaw,
  safeImageUrl,
  searchCards,
  sortJudgeBookCards,
  toCardPayload,
  updateCardInRaw,
} from "@/lib/judge-book/model";

const NOW = 1_700_000_000_000;
const actor = { uid: "u1", name: "Ada", teamId: "T1" };

describe("normalizeJudgeBookCard", () => {
  it("reads a stored row and trims id and prompt", () => {
    const card = normalizeJudgeBookCard({ id: " jb-1 ", prompt: " Members ", answer: "34", createdAt: 5, updatedAt: 9, teamId: "T1" }, "team-doc", NOW);
    expect(card).toMatchObject({ id: "jb-1", prompt: "Members", answer: "34", imageUrl: "", createdAt: 5, updatedAt: 9, teamId: "T1", source: "team-doc" });
  });
  it("hides rows without an id or a prompt, and non-objects", () => {
    expect(normalizeJudgeBookCard({ prompt: "x" })).toBeNull();
    expect(normalizeJudgeBookCard({ id: "a", prompt: "  " })).toBeNull();
    expect(normalizeJudgeBookCard("nope")).toBeNull();
    expect(normalizeJudgeBookCard(null)).toBeNull();
  });
  it("falls back: updatedAt to createdAt, both to now", () => {
    expect(normalizeJudgeBookCard({ id: "a", prompt: "p", createdAt: 7 }, "team-doc", NOW)).toMatchObject({ createdAt: 7, updatedAt: 7 });
    expect(normalizeJudgeBookCard({ id: "a", prompt: "p" }, "team-doc", NOW)).toMatchObject({ createdAt: NOW, updatedAt: NOW });
    expect(normalizeJudgeBookCard({ id: "a", prompt: "p", createdAt: "bad", updatedAt: -3 }, "team-doc", NOW)).toMatchObject({ createdAt: NOW, updatedAt: NOW });
  });
});

describe("reading", () => {
  it("cardsFromTeamDoc skips invalid rows, stamps the team and sorts newest first", () => {
    const cards = cardsFromTeamDoc(
      [{ id: "a", prompt: "A", updatedAt: 1 }, { id: "", prompt: "bad" }, { id: "b", prompt: "B", updatedAt: 3 }, 42, { id: "c", prompt: "C", updatedAt: 2, teamId: "other" }],
      "T1",
      NOW
    );
    expect(cards.map((c) => c.id)).toEqual(["b", "c", "a"]);
    expect(cards.every((c) => c.teamId === "T1" && c.source === "team-doc")).toBe(true);
  });
  it("cardsFromTeamDoc tolerates a missing or non-array field", () => {
    expect(cardsFromTeamDoc(undefined, "T1")).toEqual([]);
    expect(cardsFromTeamDoc({ a: 1 }, "T1")).toEqual([]);
  });
  it("cardFromLegacyDoc uses the doc id and marks the source", () => {
    expect(cardFromLegacyDoc("doc9", { id: "ignored", prompt: "Q", teamId: "T1" }, NOW)).toMatchObject({ id: "doc9", source: "legacy-collection", teamId: "T1" });
    expect(cardFromLegacyDoc("doc9", { answer: "no prompt" }, NOW)).toBeNull();
    expect(cardFromLegacyDoc("doc9", null, NOW)).toBeNull();
  });
  it("sortJudgeBookCards does not mutate its input", () => {
    const a = normalizeJudgeBookCard({ id: "a", prompt: "A", updatedAt: 1 })!;
    const b = normalizeJudgeBookCard({ id: "b", prompt: "B", updatedAt: 2 })!;
    const input = [a, b];
    expect(sortJudgeBookCards(input).map((c) => c.id)).toEqual(["b", "a"]);
    expect(input.map((c) => c.id)).toEqual(["a", "b"]);
  });
});

describe("edit rights", () => {
  it("admins, team coaches and judge awards (primary or secondary) edit", () => {
    expect(canEditJudgeBook({ uid: "x", isAdmin: true })).toBe(true);
    expect(canEditJudgeBook({ uid: "x", primaryRole: "team-coach" })).toBe(true);
    expect(canEditJudgeBook({ uid: "x", primaryRole: "match-scout", secondaryRoles: ["judge-awards"] })).toBe(true);
  });
  it("others read, unless granted judge-book-edit", () => {
    expect(canEditJudgeBook({ uid: "x", primaryRole: "match-scout", secondaryRoles: ["media"] })).toBe(false);
    expect(canEditJudgeBook({ uid: "x", primaryRole: "match-scout" }, ["x"])).toBe(true);
    expect(canEditJudgeBook({ uid: "x", primaryRole: "match-scout" }, ["y"])).toBe(false);
    expect(canEditJudgeBook({ primaryRole: "match-scout" }, [""])).toBe(false);
    expect(canEditJudgeBook(null)).toBe(false);
    expect(canEditJudgeBook(undefined)).toBe(false);
  });
  it("judgeBookEditGrants reads the uid list, cleaned", () => {
    expect(judgeBookEditGrants({ "judge-book-edit": [" a ", "a", "", 7, null, "b"] })).toEqual(["a", "7", "b"]);
    expect(judgeBookEditGrants({ other: ["a"] })).toEqual([]);
    expect(judgeBookEditGrants({ "judge-book-edit": "a" })).toEqual([]);
    expect(judgeBookEditGrants(null)).toEqual([]);
  });
});

describe("search and image urls", () => {
  const cards = [
    normalizeJudgeBookCard({ id: "a", prompt: "Team size", answer: "34 students" })!,
    normalizeJudgeBookCard({ id: "b", prompt: "Build season", answer: "8 weeks" })!,
  ];
  it("matches the question or the answer, ignoring case", () => {
    expect(searchCards(cards, "STUDENTS").map((c) => c.id)).toEqual(["a"]);
    expect(searchCards(cards, "build").map((c) => c.id)).toEqual(["b"]);
    expect(searchCards(cards, "zzz")).toEqual([]);
  });
  it("a blank query keeps all", () => {
    expect(searchCards(cards, "   ")).toHaveLength(2);
  });
  it("safeImageUrl allows http(s) only", () => {
    expect(safeImageUrl(" https://example.com/a.png ")).toBe("https://example.com/a.png");
    expect(safeImageUrl("http://example.com/a.png")).toBe("http://example.com/a.png");
    expect(safeImageUrl("javascript:alert(1)")).toBeNull();
    expect(safeImageUrl("data:image/png;base64,AAAA")).toBeNull();
    expect(safeImageUrl("not a url")).toBeNull();
    expect(safeImageUrl("")).toBeNull();
    expect(safeImageUrl(undefined)).toBeNull();
  });
});

describe("drafts", () => {
  it("cleanDrafts trims and drops blank questions", () => {
    expect(cleanDrafts([{ prompt: " a ", answer: " b ", imageUrl: " c " }, { prompt: "  ", answer: "x", imageUrl: "" }])).toEqual([{ prompt: "a", answer: "b", imageUrl: "c", awards: [] }]);
  });
  it("parseMultiDraft reads question | answer | image per line", () => {
    expect(parseMultiDraft("Member count | 34 students | https://x/y.png\r\n\nBuild season length | 8 weeks\nJust a question")).toEqual([
      { prompt: "Member count", answer: "34 students", imageUrl: "https://x/y.png" },
      { prompt: "Build season length", answer: "8 weeks", imageUrl: "" },
      { prompt: "Just a question", answer: "", imageUrl: "" },
    ]);
  });
  it("parseCsvDrafts maps a header row by name, in any column order", () => {
    const csv = "Answer,Question,Image URL\n34 students,Member count,https://x/y.png\n8 weeks,Build season,\n";
    expect(parseCsvDrafts(csv)).toEqual([
      { prompt: "Member count", answer: "34 students", imageUrl: "https://x/y.png" },
      { prompt: "Build season", answer: "8 weeks", imageUrl: "" },
    ]);
  });
  it("parseCsvDrafts without a header uses question, answer, image order, and keeps quoted commas", () => {
    expect(parseCsvDrafts('"Hello, world",answer one\nsecond,,https://x/z.png')).toEqual([
      { prompt: "Hello, world", answer: "answer one", imageUrl: "" },
      { prompt: "second", answer: "", imageUrl: "https://x/z.png" },
    ]);
  });
  it("parseCsvDrafts with only an answer column header leaves the prompt at column 0", () => {
    expect(parseCsvDrafts("a,details\nQ1,A1")).toEqual([{ prompt: "Q1", answer: "A1", imageUrl: "" }]);
    expect(parseCsvDrafts("")).toEqual([]);
  });
});

describe("building cards", () => {
  it("newJudgeBookId has CS's format", () => {
    expect(newJudgeBookId(NOW, () => 0.5)).toMatch(/^jb-1700000000000-[a-z0-9]{1,6}$/);
  });
  it("buildNewCards stamps the actor, one timestamp, and drops blank questions", () => {
    let n = 0;
    const cards = buildNewCards([{ prompt: " Q ", answer: "A", imageUrl: "" }, { prompt: "", answer: "x", imageUrl: "" }], actor, NOW, () => `id${++n}`);
    expect(cards).toEqual([
      {
        id: "id1",
        teamId: "T1",
        prompt: "Q",
        answer: "A",
        imageUrl: "",
        awards: [],
        createdAt: NOW,
        updatedAt: NOW,
        createdByUid: "u1",
        createdByName: "Ada",
        updatedByUid: "u1",
        updatedByName: "Ada",
        source: "team-doc",
      },
    ]);
  });
  it("uses Unknown when the actor has no name", () => {
    expect(buildNewCards([{ prompt: "Q", answer: "", imageUrl: "" }], { ...actor, name: "" }, NOW)[0].createdByName).toBe("Unknown");
  });
  it("buildCardPatch refuses an empty question and trims the rest", () => {
    expect(buildCardPatch({ prompt: " ", answer: "a", imageUrl: "" }, actor, NOW)).toBeNull();
    expect(buildCardPatch({ prompt: " Q ", answer: " A ", imageUrl: " u " }, actor, NOW)).toEqual({
      prompt: "Q",
      answer: "A",
      imageUrl: "u",
      awards: [],
      updatedAt: NOW,
      updatedByUid: "u1",
      updatedByName: "Ada",
    });
  });
  it("toCardPayload drops source and blanks missing optionals", () => {
    const card = normalizeJudgeBookCard({ id: "a", prompt: "P", createdAt: 1 }, "legacy-collection", NOW)!;
    const payload = toCardPayload(card);
    expect(payload).not.toHaveProperty("source");
    expect(payload).toMatchObject({ id: "a", prompt: "P", imageUrl: "", createdByUid: "", updatedByName: "" });
  });
});

describe("writes on the raw team-doc array keep what they don't know (D10)", () => {
  const raw = [
    { id: "a", prompt: "A", answer: "1", updatedAt: 1, createdAt: 1, pinned: true },
    { id: "", prompt: "unreadable row" },
    "stray string",
    { id: "b", prompt: "B", updatedAt: 2, createdAt: 2, extraField: { nested: 1 } },
  ];

  it("adds new cards first and leaves every old row alone", () => {
    const card = buildNewCards([{ prompt: "New", answer: "", imageUrl: "" }], actor, NOW, () => "n1")[0];
    const next = addCardsToRaw(raw, [card]);
    expect(next).toHaveLength(5);
    expect((next[0] as { id: string }).id).toBe("n1");
    expect(next.slice(1)).toEqual(raw);
  });
  it("add on a missing array starts one", () => {
    const card = buildNewCards([{ prompt: "New", answer: "", imageUrl: "" }], actor, NOW, () => "n1")[0];
    expect(addCardsToRaw(undefined, [card])).toHaveLength(1);
  });
  it("update merges only the edited fields into the matching row", () => {
    const patch = buildCardPatch({ prompt: "A2", answer: "2", imageUrl: "" }, actor, NOW)!;
    const { rows, found } = updateCardInRaw(raw, "a", patch);
    expect(found).toBe(true);
    expect(rows[0]).toEqual({ id: "a", prompt: "A2", answer: "2", imageUrl: "", awards: [], updatedAt: NOW, createdAt: 1, pinned: true, updatedByUid: "u1", updatedByName: "Ada" });
    expect(rows.slice(1)).toEqual(raw.slice(1));
  });
  it("update reports a row that is gone", () => {
    const patch = buildCardPatch({ prompt: "X", answer: "", imageUrl: "" }, actor, NOW)!;
    const result = updateCardInRaw(raw, "zzz", patch);
    expect(result.found).toBe(false);
    expect(result.rows).toEqual(raw);
  });
  it("remove drops only the matching row", () => {
    expect(removeCardFromRaw(raw, "a")).toEqual(raw.slice(1));
    expect(removeCardFromRaw(raw, "nope")).toEqual(raw);
    expect(removeCardFromRaw(undefined, "a")).toEqual([]);
  });
});

describe("awards on a card", () => {
  it("normalizeAwards keeps strings, trimmed, once each, in order; anything else is empty", () => {
    expect(normalizeAwards([" quality ", "quality", "", 7, null, "imagery"])).toEqual(["quality", "imagery"]);
    expect(normalizeAwards("quality")).toEqual([]);
    expect(normalizeAwards(undefined)).toEqual([]);
  });
  it("a stored row reads its awards, an old row has none", () => {
    expect(normalizeJudgeBookCard({ id: "a", prompt: "p", awards: ["quality", "bad", "quality"] })!.awards).toEqual(["quality", "bad"]);
    expect(normalizeJudgeBookCard({ id: "a", prompt: "p" })!.awards).toEqual([]);
  });
  it("a new card, an edit and the stored row carry the awards; an unknown id is kept", () => {
    const card = buildNewCards([{ prompt: "Q", answer: "", imageUrl: "", awards: ["quality", "gone-award"] }], actor, NOW, () => "n1")[0];
    expect(card.awards).toEqual(["quality", "gone-award"]);
    expect(toCardPayload(card)).toMatchObject({ awards: ["quality", "gone-award"] });
    const patch = buildCardPatch({ prompt: "Q", answer: "", imageUrl: "", awards: ["imagery"] }, actor, NOW)!;
    expect(patch.awards).toEqual(["imagery"]);
    const { rows } = updateCardInRaw([toCardPayload(card)], "n1", patch);
    expect((rows[0] as { awards: string[] }).awards).toEqual(["imagery"]);
  });
  it("cardToDraft and emptyDraft carry the awards", () => {
    expect(cardToDraft({ prompt: "p", answer: "a", imageUrl: "", awards: ["x"] }).awards).toEqual(["x"]);
    expect(cardToDraft({ prompt: "p", answer: "a", imageUrl: "" }).awards).toEqual([]);
  });
});

describe("layoutByAward", () => {
  const groups = [
    { id: "g1", label: "One", awards: [{ id: "a", label: "A" }, { id: "b", label: "B" }] },
    { id: "g2", label: "Two", awards: [{ id: "c", label: "C" }] },
  ];
  const mk = (id: string, awards: string[]) => normalizeJudgeBookCard({ id, prompt: id, awards })!;
  const cards = [mk("x", ["a", "c"]), mk("y", []), mk("z", ["b", "old"]), mk("w", ["a"])];

  it("lists every configured award in config order, a card under each of its awards, in the order given", () => {
    const layout = layoutByAward(cards, groups);
    expect(layout.groups.map((g) => [g.id, g.awards.map((a) => [a.id, a.cards.map((c) => c.id)])])).toEqual([
      ["g1", [["a", ["x", "w"]], ["b", ["z"]]]],
      ["g2", [["c", ["x"]]]],
    ]);
  });
  it("puts cards without an award under Unassigned and unknown ids under Other, so nothing disappears", () => {
    const layout = layoutByAward(cards, groups);
    expect(layout.unassigned.map((c) => c.id)).toEqual(["y"]);
    expect(layout.other.map((s) => [s.id, s.cards.map((c) => c.id)])).toEqual([["old", ["z"]]]);
  });
  it("an empty book still lists the empty awards", () => {
    const layout = layoutByAward([], groups);
    expect(layout.groups.flatMap((g) => g.awards).every((a) => a.cards.length === 0)).toBe(true);
    expect(layout.unassigned).toEqual([]);
  });
  it("awardLabel reads the label, an unknown id reads as itself", () => {
    expect(awardLabel(groups, "b")).toBe("B");
    expect(awardLabel(groups, "zzz")).toBe("zzz");
  });
});

describe("each program's award list", () => {
  it.each([["frc", FRC_PROGRAM], ["ftc", FTC_PROGRAM]] as const)("%s has a sound list (unique ids, no empty group)", (_name, program) => {
    expect(program.judgeBook.groups.length).toBeGreaterThan(0);
    expect(awardListProblems(program.judgeBook.groups)).toEqual([]);
  });
  it("awardListProblems reports an empty group, a repeated id and a missing label", () => {
    expect(awardListProblems([{ id: "g", label: "G", awards: [] }])).toEqual(['group "g" has no awards']);
    expect(awardListProblems([{ id: "g", label: "G", awards: [{ id: "a", label: "A" }, { id: "a", label: "A2" }] }])).toEqual(['award id "a" is used twice']);
    expect(awardListProblems([{ id: "g", label: "G", awards: [{ id: "a", label: "" }] }])).toEqual(['an award in "g" needs an id and a label']);
  });
  it("FRC lists the owner's 17 awards and FTC its 11", () => {
    const count = (p: typeof FRC_PROGRAM) => p.judgeBook.groups.reduce((n, g) => n + g.awards.length, 0);
    expect(count(FRC_PROGRAM)).toBe(17);
    expect(count(FTC_PROGRAM)).toBe(11);
  });
});

describe("the award filter (T-222)", () => {
  const groups = [
    { id: "g1", label: "One", awards: [{ id: "a", label: "A" }, { id: "b", label: "B" }] },
    { id: "g2", label: "Two", awards: [{ id: "c", label: "C" }] },
  ];
  const mk = (id: string, awards: string[]) => normalizeJudgeBookCard({ id, prompt: id, awards })!;
  const cards = [mk("x", ["a", "c"]), mk("y", []), mk("z", ["b", "old"]), mk("w", ["a"])];
  const ids = (list: { id: string }[]) => list.map((c) => c.id);

  it("reads a select value back, and anything unknown is every award", () => {
    expect(parseAwardFilter("group:g2", groups)).toEqual({ kind: "group", id: "g2" });
    expect(parseAwardFilter("award:b", groups)).toEqual({ kind: "award", id: "b" });
    expect(parseAwardFilter("award:gone", groups)).toEqual(ALL_AWARDS);
    expect(parseAwardFilter("group:a", groups)).toEqual(ALL_AWARDS);
    expect(parseAwardFilter("nonsense", groups)).toEqual(ALL_AWARDS);
    expect(awardFilterValue({ kind: "award", id: "b" })).toBe("award:b");
    expect(awardFilterValue(ALL_AWARDS)).toBe("all");
  });

  it("keeps the cards filed under the category's awards, or under the one award, in order", () => {
    expect(ids(filterCardsByAward(cards, groups, ALL_AWARDS))).toEqual(["x", "y", "z", "w"]);
    expect(ids(filterCardsByAward(cards, groups, { kind: "group", id: "g1" }))).toEqual(["x", "z", "w"]);
    expect(ids(filterCardsByAward(cards, groups, { kind: "group", id: "g2" }))).toEqual(["x"]);
    expect(ids(filterCardsByAward(cards, groups, { kind: "award", id: "b" }))).toEqual(["z"]);
  });

  it("narrows the by-award layout to the category or the award, and drops Other and Unassigned while on", () => {
    const layout = layoutByAward(cards, groups);
    expect(filterAwardLayout(layout, ALL_AWARDS)).toBe(layout);
    const byGroup = filterAwardLayout(layout, { kind: "group", id: "g2" });
    expect(byGroup.groups.map((g) => [g.id, g.awards.map((a) => a.id)])).toEqual([["g2", ["c"]]]);
    expect(byGroup.other).toEqual([]);
    expect(byGroup.unassigned).toEqual([]);
    const byAward = filterAwardLayout(layout, { kind: "award", id: "b" });
    expect(byAward.groups.map((g) => [g.id, g.awards.map((a) => [a.id, ids(a.cards)])])).toEqual([["g1", [["b", ["z"]]]]]);
  });
});
