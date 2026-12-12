import { beforeEach, describe, expect, it, vi } from "vitest";

// T-108: how a Judge Book write reaches the database. A team admin writes the team document from the browser ("direct"); every other editor goes through the
// server route ("server"), because the rules let only an admin write that document.
const m = vi.hoisted(() => ({
  api: { create: vi.fn(), update: vi.fn(), remove: vi.fn(), setGuidelines: vi.fn() },
  runTransaction: vi.fn(),
  updateDoc: vi.fn(),
  deleteDoc: vi.fn(),
  txSet: vi.fn(),
  txUpdate: vi.fn(),
  teamDoc: {} as Record<string, unknown>,
}));
vi.mock("@/lib/firebase/client", () => ({ db: { fake: true }, isFirebaseConfigured: () => true }));
vi.mock("@/lib/firebase/metered", () => ({
  collection: vi.fn(),
  deleteDoc: m.deleteDoc,
  doc: (_db: unknown, path: string, id: string) => ({ path: `${path}/${id}` }),
  getDocs: vi.fn(),
  onSnapshot: vi.fn(),
  query: vi.fn(),
  runTransaction: m.runTransaction,
  updateDoc: m.updateDoc,
  where: vi.fn(),
}));
vi.mock("@/lib/judge-book/client", () => ({ judgeBookApi: m.api }));

import { createCards, deleteCard, updateCard, writeGuidelines } from "@/lib/judge-book/store";
import { buildCardPatch, buildNewCards, normalizeJudgeBookCard, type CardDraft } from "@/lib/judge-book/model";

const draft: CardDraft = { prompt: "Q", answer: "A", imageUrl: "", awards: ["quality"] };
const actor = { uid: "u1", name: "Ann", teamId: "T1" };
const teamCard = normalizeJudgeBookCard({ id: "c1", prompt: "Q" }, "team-doc")!;
const legacyCard = normalizeJudgeBookCard({ id: "old", prompt: "Q" }, "legacy-collection")!;

beforeEach(() => {
  vi.clearAllMocks();
  m.teamDoc = { judgeBookGuidelines: { quality: ["Old?"], other: ["Keep"] }, judgeBookCards: [] };
  m.runTransaction.mockImplementation(async (_db: unknown, fn: (tx: unknown) => Promise<void>) =>
    fn({ get: async () => ({ exists: () => true, data: () => m.teamDoc }), set: m.txSet, update: m.txUpdate })
  );
});

describe("cards", () => {
  it("server: calls the route with the drafts and never writes the team document itself", async () => {
    await createCards("frc", actor, buildNewCards([draft], actor), [draft], "server");
    expect(m.api.create).toHaveBeenCalledWith("frc", "T1", [draft]);
    expect(m.runTransaction).not.toHaveBeenCalled();
    await updateCard("ftc", "T1", teamCard, buildCardPatch(draft, actor)!, draft, "server");
    expect(m.api.update).toHaveBeenCalledWith("ftc", "T1", "c1", draft);
    await deleteCard("ftc", "T1", teamCard, "server");
    expect(m.api.remove).toHaveBeenCalledWith("ftc", "T1", "c1");
    expect(m.runTransaction).not.toHaveBeenCalled();
  });

  it("direct: writes the program's team document in a transaction and never calls the route", async () => {
    await createCards("ftc", actor, buildNewCards([draft], actor), [draft], "direct");
    expect(m.api.create).not.toHaveBeenCalled();
    expect(m.runTransaction).toHaveBeenCalledTimes(1);
    expect(m.txSet.mock.calls[0][0]).toEqual({ path: "programs/ftc/teams/T1" });
    await updateCard("frc", "T1", { ...teamCard }, buildCardPatch(draft, actor)!, draft, "direct").catch(() => {});
    expect(m.api.update).not.toHaveBeenCalled();
  });

  it("a card read from the old collection can only be changed by an admin: the route is not used and the message says so", async () => {
    await expect(updateCard("frc", "T1", legacyCard, buildCardPatch(draft, actor)!, draft, "server")).rejects.toThrow(/^That card/);
    await expect(deleteCard("frc", "T1", legacyCard, "server")).rejects.toThrow(/^That card/);
    expect(m.api.update).not.toHaveBeenCalled();
    expect(m.api.remove).not.toHaveBeenCalled();
    await updateCard("frc", "T1", legacyCard, buildCardPatch(draft, actor)!, draft, "direct");
    await deleteCard("frc", "T1", legacyCard, "direct");
    expect(m.updateDoc).toHaveBeenCalledTimes(1);
    expect(m.deleteDoc).toHaveBeenCalledTimes(1);
  });
});

describe("guidelines (T-109)", () => {
  it("server: calls the route", async () => {
    await writeGuidelines("ftc", "T1", "inspire", ["Why?"], "server");
    expect(m.api.setGuidelines).toHaveBeenCalledWith("ftc", "T1", "inspire", ["Why?"]);
    expect(m.runTransaction).not.toHaveBeenCalled();
  });

  it("direct: replaces the whole map on the latest document, keeping the other awards and dropping an award left empty", async () => {
    await writeGuidelines("frc", "T1", "quality", ["  New?  ", "New?", ""], "direct");
    expect(m.api.setGuidelines).not.toHaveBeenCalled();
    expect(m.txUpdate.mock.calls[0][0]).toEqual({ path: "teams/T1" });
    expect(m.txUpdate.mock.calls[0][1]).toEqual({ judgeBookGuidelines: { quality: ["New?"], other: ["Keep"] } });
    await writeGuidelines("frc", "T1", "quality", [], "direct");
    expect(m.txUpdate.mock.calls[1][1]).toEqual({ judgeBookGuidelines: { other: ["Keep"] } });
  });
});
