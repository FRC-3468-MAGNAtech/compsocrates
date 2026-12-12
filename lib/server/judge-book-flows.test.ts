import { beforeEach, describe, expect, it } from "vitest";
import { PROGRAMS } from "@/config/programs";
import type { ProgramId } from "@/config/programs/types";
import { programPath } from "@/lib/firebase/paths";
import { FakeFirestore } from "@/lib/server/test-support/fake-firestore";
import { JUDGE_BOOK_LIMITS, judgeBookWrite, parseDraft, parseRequest, standingOnTeam, type JudgeBookInput } from "@/lib/server/judge-book-flows";
import type { Actor } from "@/lib/server/membership-flows";

// One suite for BOTH programs: fixtures come from the program's own config (field names, paths), the assertions are the same.

const NOW = 1_700_000_000_000;
let fake: FakeFirestore;
const db = () => fake.asFirestore();
const actor = (uid: string, over: Partial<Actor> = {}): Actor => ({ uid, name: `Token ${uid}`, email: null, isPlatformOwner: false, ...over });

function kit(program: ProgramId) {
  const m = PROGRAMS[program].membership;
  const f = m.userFields;
  const path = (name: string, id: string) => `${programPath(program, name)}/${id}`;
  const award = PROGRAMS[program].judgeBook.groups[0].awards[0].id;
  const userDoc = (teamId: string, over: Record<string, unknown> = {}) => ({
    [m.nameFields[0]]: "Profile Name",
    teamId,
    [f.role]: "match-scout",
    ...(f.roles ? { [f.roles]: ["match-scout"] } : {}),
    [f.secondaryRoles]: [],
    [f.isAdmin]: false,
    [f.isOwner]: false,
    ...over,
  });
  const seedTeam = (id: string, over: Record<string, unknown> = {}) => fake.seed(path("teams", id), { name: `T ${id}`, ...over });
  const seedUser = (uid: string, doc: Record<string, unknown>) => fake.seed(path("users", uid), doc);
  const seedMem = (teamId: string, uid: string, over: Record<string, unknown> = {}) =>
    fake.seed(path("memberships", `${teamId}_${uid}`), { uid, teamId, role: "match-scout", roles: f.roles ? ["match-scout"] : null, secondaryRoles: [], isAdmin: false, isOwner: false, fieldTeamIds: null, name: "Member Name", status: "active", origin: "pointer", joinedAt: 1, leftAt: null, endedBy: null, updatedAt: 1, ...over });
  const team = (id: string) => fake.read(path("teams", id)) as Record<string, unknown>;
  const cards = (id: string) => (team(id).judgeBookCards ?? []) as Record<string, unknown>[];
  return { f, award, userDoc, seedTeam, seedUser, seedMem, team, cards, role: (id: string) => ({ [f.role]: id }) };
}

beforeEach(() => {
  fake = new FakeFirestore();
});

describe.each(["frc", "ftc"] as const)("Judge Book writes (%s)", (program) => {
  const k = () => kit(program);
  const call = (who: string, input: Omit<JudgeBookInput, "program">, a: Partial<Actor> = {}) => judgeBookWrite(db(), actor(who, a), { program, ...input }, NOW);

  it("a Judge Awards member who is not an admin can add a card, stamped with their own name and uid", async () => {
    const x = k();
    x.seedTeam("T1");
    x.seedUser("u1", x.userDoc("T1", x.role("judge-awards")));
    const res = await call("u1", { teamId: "T1", action: "create", cards: [{ prompt: "Why us?", answer: "Because", imageUrl: "", awards: [x.award] }] });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, added: 1 });
    const [card] = x.cards("T1");
    expect(card).toMatchObject({ prompt: "Why us?", teamId: "T1", awards: [x.award], createdByUid: "u1", createdByName: "Profile Name", updatedByUid: "u1" });
    expect(x.team("T1").judgeBookUpdatedAt).toBe(NOW);
  });

  it("each editor role may change cards: Team Coach, Team Mentor, a secondary Judge Awards, a granted member, an admin", async () => {
    const x = k();
    x.seedTeam("T1", { formAccessOverrides: { "judge-book-edit": ["granted"] } });
    x.seedUser("coach", x.userDoc("T1", x.role("team-coach")));
    x.seedUser("mentor", x.userDoc("T1", x.role("team-mentor")));
    x.seedUser("second", x.userDoc("T1", { [x.f.secondaryRoles]: ["judge-awards"] }));
    x.seedUser("granted", x.userDoc("T1"));
    x.seedUser("admin", x.userDoc("T1", { [x.f.isAdmin]: true }));
    for (const uid of ["coach", "mentor", "second", "granted", "admin"]) {
      const res = await call(uid, { teamId: "T1", action: "create", cards: [{ prompt: `By ${uid}` }] });
      expect(res.status, uid).toBe(200);
    }
    expect(x.cards("T1")).toHaveLength(5);
  });

  it("a member with no editor role and no grant is refused (403 not_editor) and nothing is written", async () => {
    const x = k();
    x.seedTeam("T1");
    x.seedUser("u1", x.userDoc("T1"));
    const res = await call("u1", { teamId: "T1", action: "create", cards: [{ prompt: "Nope" }] });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("not_editor");
    expect(x.cards("T1")).toHaveLength(0);
  });

  it("someone who is not on the team is refused, even with an editor role on another team and even as a platform owner", async () => {
    const x = k();
    x.seedTeam("T1");
    x.seedTeam("T2");
    x.seedUser("u1", x.userDoc("T2", x.role("judge-awards")));
    expect((await call("u1", { teamId: "T1", action: "create", cards: [{ prompt: "Nope" }] })).body.code).toBe("not_a_member");
    expect((await call("nobody", { teamId: "T1", action: "create", cards: [{ prompt: "Nope" }] }, { isPlatformOwner: true })).status).toBe(403);
    expect(x.cards("T1")).toHaveLength(0);
  });

  it("an active membership of the team counts when it is not the person's active team; a past one does not", async () => {
    const x = k();
    x.seedTeam("T1");
    x.seedTeam("T2");
    x.seedUser("u1", x.userDoc("T2"));
    x.seedMem("T1", "u1", { role: "judge-awards" });
    expect((await call("u1", { teamId: "T1", action: "create", cards: [{ prompt: "Via membership" }] })).status).toBe(200);
    x.seedMem("T1", "u1", { role: "judge-awards", status: "past" });
    expect((await call("u1", { teamId: "T1", action: "create", cards: [{ prompt: "Past" }] })).status).toBe(403);
  });

  it("updates and deletes a card, keeps rows and fields it does not know, and says so when the card is gone", async () => {
    const x = k();
    x.seedTeam("T1", { judgeBookCards: [{ id: "a", prompt: "Old", answer: "x", futureField: 7 }, { id: "b", prompt: "Keep", mystery: true }, "not a card"] });
    x.seedUser("u1", x.userDoc("T1", x.role("judge-awards")));
    expect((await call("u1", { teamId: "T1", action: "update", cardId: "a", draft: { prompt: "New", answer: "y", imageUrl: "", awards: [x.award] } })).status).toBe(200);
    expect(x.cards("T1")[0]).toMatchObject({ id: "a", prompt: "New", answer: "y", futureField: 7, awards: [x.award], updatedByUid: "u1" });
    expect((await call("u1", { teamId: "T1", action: "update", cardId: "zzz", draft: { prompt: "X" } })).body.code).toBe("card_not_found");
    expect((await call("u1", { teamId: "T1", action: "delete", cardId: "a" })).status).toBe(200);
    expect(x.cards("T1")).toEqual([{ id: "b", prompt: "Keep", mystery: true }, "not a card"]);
  });

  it("refuses bad input with a 400 and writes nothing: a blank title, over-long text, wrong types, an unknown action, a missing program", async () => {
    const x = k();
    x.seedTeam("T1");
    x.seedUser("u1", x.userDoc("T1", x.role("judge-awards")));
    const bodies: Omit<JudgeBookInput, "program">[] = [
      { teamId: "T1", action: "create", cards: [{ prompt: "   " }] },
      { teamId: "T1", action: "create", cards: [{ prompt: "a".repeat(JUDGE_BOOK_LIMITS.prompt + 1) }] },
      { teamId: "T1", action: "create", cards: [{ prompt: 5 }] },
      { teamId: "T1", action: "create", cards: [] },
      { teamId: "T1", action: "frobnicate" },
      { teamId: "a/b", action: "delete", cardId: "x" },
    ];
    for (const body of bodies) expect((await call("u1", body)).status, JSON.stringify(body)).toBe(400);
    expect((await judgeBookWrite(db(), actor("u1"), { teamId: "T1", action: "delete", cardId: "x" }, NOW)).body.code).toBe("program_required");
    expect(x.cards("T1")).toHaveLength(0);
  });

  it("refuses a book that would pass the document size cap (413)", async () => {
    const x = k();
    x.seedTeam("T1", { judgeBookCards: [{ id: "big", prompt: "Big", answer: "z".repeat(JUDGE_BOOK_LIMITS.docChars) }] });
    x.seedUser("u1", x.userDoc("T1", x.role("judge-awards")));
    expect((await call("u1", { teamId: "T1", action: "create", cards: [{ prompt: "One more" }] })).status).toBe(413);
  });

  it("answers 404 for a team that does not exist", async () => {
    const x = k();
    x.seedUser("u1", x.userDoc("T1", x.role("judge-awards")));
    expect((await call("u1", { teamId: "T1", action: "create", cards: [{ prompt: "X" }] })).body.code).toBe("no_team");
  });

  it("limits how many writes one account can make in an hour", async () => {
    const x = k();
    x.seedTeam("T1");
    x.seedUser("u1", x.userDoc("T1", x.role("judge-awards")));
    fake.seed(`rateLimits/judge-book_u1_${Math.floor(NOW / (60 * 60 * 1000))}`, { count: 240 });
    const res = await call("u1", { teamId: "T1", action: "create", cards: [{ prompt: "X" }] });
    expect(res.status).toBe(429);
  });

  describe("guidelines", () => {
    it("a Team Coach, Team Mentor or admin writes an award's questions; clearing them removes the award; other awards are kept as stored", async () => {
      const x = k();
      x.seedTeam("T1", { judgeBookGuidelines: { other: ["Keep me"], retired: "odd value" } });
      x.seedUser("coach", x.userDoc("T1", x.role("team-coach")));
      x.seedUser("mentor", x.userDoc("T1", x.role("team-mentor")));
      x.seedUser("admin", x.userDoc("T1", { [x.f.isAdmin]: true }));
      for (const uid of ["coach", "mentor", "admin"]) {
        expect((await call(uid, { teamId: "T1", action: "guidelines", awardId: x.award, questions: [`Why, ${uid}?`, "  ", `Why, ${uid}?`] })).status, uid).toBe(200);
      }
      expect(x.team("T1").judgeBookGuidelines).toEqual({ other: ["Keep me"], retired: "odd value", [x.award]: ["Why, admin?"] });
      expect((await call("coach", { teamId: "T1", action: "guidelines", awardId: x.award, questions: [] })).status).toBe(200);
      expect(x.team("T1").judgeBookGuidelines).toEqual({ other: ["Keep me"], retired: "odd value" });
    });

    it("a Judge Awards member and a granted member edit cards but are refused the questions (403 not_guidelines_editor)", async () => {
      const x = k();
      x.seedTeam("T1", { formAccessOverrides: { "judge-book-edit": ["granted"] } });
      x.seedUser("judge", x.userDoc("T1", x.role("judge-awards")));
      x.seedUser("granted", x.userDoc("T1"));
      for (const uid of ["judge", "granted"]) {
        const res = await call(uid, { teamId: "T1", action: "guidelines", awardId: x.award, questions: ["Q?"] });
        expect(res.status, uid).toBe(403);
        expect(res.body.code).toBe("not_guidelines_editor");
      }
      expect(x.team("T1").judgeBookGuidelines).toBeUndefined();
    });

    it("refuses an award the program does not have, too many or too long questions, and a non-list", async () => {
      const x = k();
      x.seedTeam("T1");
      x.seedUser("coach", x.userDoc("T1", x.role("team-coach")));
      const refused = [
        { awardId: "not-an-award", questions: ["Q?"] },
        { awardId: x.award, questions: Array.from({ length: 13 }, (_, i) => `Q${i}`) },
        { awardId: x.award, questions: ["q".repeat(201)] },
        { awardId: x.award, questions: "one question" },
        { awardId: x.award, questions: [4] },
      ];
      for (const body of refused) expect((await call("coach", { teamId: "T1", action: "guidelines", ...body })).status, JSON.stringify(body)).toBe(400);
      expect(x.team("T1").judgeBookGuidelines).toBeUndefined();
    });

    it("an award the list no longer has can still be cleared when the team stored questions under it", async () => {
      const x = k();
      x.seedTeam("T1", { judgeBookGuidelines: { retired: ["Old question"] } });
      x.seedUser("coach", x.userDoc("T1", x.role("team-coach")));
      expect((await call("coach", { teamId: "T1", action: "guidelines", awardId: "retired", questions: [] })).status).toBe(200);
      expect(x.team("T1").judgeBookGuidelines).toEqual({});
    });
  });
});

describe("the pure pieces", () => {
  it("parseDraft takes the optional fields as empty and refuses wrong shapes", () => {
    expect(parseDraft({ prompt: "Q" })).toEqual({ prompt: "Q", answer: "", imageUrl: "", awards: [] });
    expect(() => parseDraft(null)).toThrow();
    expect(() => parseDraft({ prompt: "Q", awards: "x" })).toThrow();
    expect(() => parseDraft({ prompt: "Q", awards: Array.from({ length: 41 }, (_, i) => `a${i}`) })).toThrow();
  });
  it("parseRequest refuses an unknown action and a missing card id", () => {
    expect(() => parseRequest({ action: "nope" })).toThrow();
    expect(() => parseRequest({ action: "delete" })).toThrow();
    expect(parseRequest({ action: "delete", cardId: " c1 " })).toEqual({ action: "delete", cardId: "c1" });
  });
  it("standingOnTeam: the pointer wins, a membership of another team does not count, an admin is recognised in both programs", () => {
    const frc = PROGRAMS.frc.membership.userFields;
    expect(standingOnTeam("frc", "u", "T1", { teamId: "T1", [frc.isAdmin]: true }, undefined)?.editor.isAdmin).toBe(true);
    expect(standingOnTeam("frc", "u", "T1", { teamId: "T1", role: "coach" }, undefined)?.editor.isAdmin).toBe(true);
    expect(standingOnTeam("frc", "u", "T1", { teamId: "T2" }, undefined)).toBeNull();
    expect(standingOnTeam("ftc", "u", "T1", { teamId: "T1", primaryRole: "judge_awards" }, undefined)?.editor.primaryRole).toBe("judge-awards");
  });
  it("standingOnTeam names the person by the first of the program's name fields that has text", () => {
    for (const program of ["frc", "ftc"] as const) {
      const fields = PROGRAMS[program].membership.nameFields;
      expect(standingOnTeam(program, "u", "T1", { teamId: "T1", [fields[0]]: "  First Field " }, undefined)?.name).toBe("First Field");
      if (fields.length > 1) {
        expect(standingOnTeam(program, "u", "T1", { teamId: "T1", [fields[0]]: "  ", [fields[1]]: "Second Field" }, undefined)?.name).toBe("Second Field");
      }
      expect(standingOnTeam(program, "u", "T1", { teamId: "T1" }, undefined)?.name).toBe("");
    }
  });
});
