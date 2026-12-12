"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { collection, deleteDoc, doc, getDocs, onSnapshot, query, runTransaction, updateDoc, where } from "@/lib/firebase/metered";
import { PROGRAMS } from "@/config/programs";
import type { ProgramId } from "@/config/programs/types";
import { ApiError } from "@/lib/api-client";
import { db, isFirebaseConfigured } from "@/lib/firebase/client";
import { programPath } from "@/lib/firebase/paths";
import { describeFirestoreError, reportFirestoreError, type FirestoreFailure } from "@/lib/firestore-errors";
import { judgeBookApi } from "@/lib/judge-book/client";
import { GUIDELINES_FIELD, normalizeGuidelines, setAwardQuestions, type GuidelinesMap } from "@/lib/judge-book/guidelines";
import {
  addCardsToRaw,
  buildCardPatch,
  buildNewCards,
  cardFromLegacyDoc,
  cardsFromTeamDoc,
  judgeBookEditGrants,
  removeCardFromRaw,
  sortJudgeBookCards,
  updateCardInRaw,
  type Actor,
  type CardDraft,
  type CardPatch,
  type JudgeBookCard,
} from "@/lib/judge-book/model";

// Persistence for the Judge Book. Storage is CS's (D1, vault/ROUTES): the cards are an array on the team doc
// (`teams/{id}.judgeBookCards[]`, `judgeBookUpdatedAt`) and a legacy top-level `judgeBookCards` collection is read only
// while the array is empty. Team-doc writes run in a transaction over the *latest* array and merge-write (D10), so two
// editors compose and a field or row this code doesn't know is never dropped.
//
// Production CS rules (docs/cs-firestore.rules) deny the legacy collection, so that read is best-effort and fails
// silently. CS also fell back to writing the legacy collection when the team-doc write failed; that workaround is not
// ported (a denied team-doc write is reported instead), so only cards that were *read* from the legacy collection are
// written back there.

const LEGACY = "judgeBookCards";

/** Where a program keeps its teams (`teams` for the root program, a namespaced path for the other): the cards live on the team document. */
const teamsPath = (program: ProgramId): string => programPath(program, "teams");

export type WriteResult = { ok: true } | { ok: false; message: string };

function writeFailureMessage(err: unknown, action: string): string {
  if (err instanceof Error && err.message.startsWith("That card")) return err.message;
  // The server route's own refusals are written for the person (a 4xx, or its timeout); anything else gets the generic line.
  if (err instanceof ApiError && (err.status < 500 || err.code === "timeout") && err.message) return err.message;
  const { code } = describeFirestoreError(action, err);
  if (code === "permission-denied") return `${action}: the team's database rules didn't allow it. Ask a team admin.`;
  if (code === "unavailable" || code === "deadline-exceeded") return `${action}: couldn't reach the server. Check your connection and try again.`;
  return `${action}. Try again.`;
}

/** Runs `change` on the latest `judgeBookCards` array of the team doc and merge-writes the result with a fresh `judgeBookUpdatedAt`. */
async function mutateTeamCards(program: ProgramId, teamId: string, change: (raw: unknown) => unknown[]): Promise<void> {
  const ref = doc(db, teamsPath(program), teamId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const next = change(snap.exists() ? snap.data().judgeBookCards : undefined);
    tx.set(ref, { judgeBookCards: next, judgeBookUpdatedAt: Date.now() }, { merge: true });
  });
}

/**
 * How a write reaches the database. `direct` is the browser writing the team document itself (a team admin: the rules allow it); `server` is the route
 * `/api/team/judge-book` for an editor who is not an admin (Judge Awards, Team Coach, Team Mentor, a granted member), whose browser write the rules refuse.
 */
export type WriteVia = "direct" | "server";

const LEGACY_NEEDS_ADMIN = "That card came from the old Judge Book. Only a team admin can change it.";

/** Exported for the routing test (`store.via.test.ts`). */
export async function createCards(program: ProgramId, actor: Actor, cards: JudgeBookCard[], drafts: CardDraft[], via: WriteVia): Promise<void> {
  if (via === "server") {
    await judgeBookApi.create(program, actor.teamId, drafts);
    return;
  }
  await mutateTeamCards(program, actor.teamId, (raw) => addCardsToRaw(raw, cards));
}

export async function updateCard(program: ProgramId, teamId: string, card: JudgeBookCard, patch: CardPatch, draft: CardDraft, via: WriteVia): Promise<void> {
  if (card.source === "legacy-collection") {
    if (via === "server") throw new Error(LEGACY_NEEDS_ADMIN);
    await updateDoc(doc(db, LEGACY, card.id), { ...patch });
    return;
  }
  if (via === "server") {
    await judgeBookApi.update(program, teamId, card.id, draft);
    return;
  }
  let found = true;
  await mutateTeamCards(program, teamId, (raw) => {
    const result = updateCardInRaw(raw, card.id, patch);
    found = result.found;
    return result.rows;
  });
  if (!found) throw new Error("That card no longer exists. Reload the Judge Book.");
}

export async function deleteCard(program: ProgramId, teamId: string, card: JudgeBookCard, via: WriteVia): Promise<void> {
  if (card.source === "legacy-collection") {
    if (via === "server") throw new Error(LEGACY_NEEDS_ADMIN);
    await deleteDoc(doc(db, LEGACY, card.id));
    return;
  }
  if (via === "server") {
    await judgeBookApi.remove(program, teamId, card.id);
    return;
  }
  await mutateTeamCards(program, teamId, (raw) => removeCardFromRaw(raw, card.id));
}

/** Replaces one award's questions (T-109). The admin path reads the latest team document and `update`s the whole map, so an award left with no question disappears. */
export async function writeGuidelines(program: ProgramId, teamId: string, awardId: string, questions: string[], via: WriteVia): Promise<void> {
  if (via === "server") {
    await judgeBookApi.setGuidelines(program, teamId, awardId, questions);
    return;
  }
  const ref = doc(db, teamsPath(program), teamId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error("That team no longer exists.");
    tx.update(ref, { [GUIDELINES_FIELD]: setAwardQuestions(snap.data()[GUIDELINES_FIELD], awardId, questions) });
  });
}

/** Best-effort read of the legacy collection. Any failure (the production rules deny it) is an empty list, never an error. */
async function readLegacyCards(teamId: string): Promise<JudgeBookCard[]> {
  try {
    const snap = await getDocs(query(collection(db, LEGACY), where("teamId", "==", teamId)));
    const now = Date.now();
    const cards: JudgeBookCard[] = [];
    for (const d of snap.docs) {
      const card = cardFromLegacyDoc(d.id, d.data(), now);
      if (card) cards.push({ ...card, teamId });
    }
    return sortJudgeBookCards(cards);
  } catch {
    return [];
  }
}

/**
 * The team's Judge Book, live. `grants` are the uids the team gave `judge-book-edit` (read off the same team-doc snapshot);
 * pair it with `canEditJudgeBook` for the signed-in member. The write helpers return a result instead of throwing, so the
 * UI can show the reason inline. `via` is how this person's writes reach the database (see `WriteVia`): "direct" for a team admin, "server" for any other
 * editor. `guidelines` (T-109) come off the same team-document snapshot, so they cost no extra listener or read.
 */
export function useJudgeBook(program: ProgramId, teamId: string | null, actor: { uid: string; name: string } | null, via: WriteVia = "direct") {
  const legacyCollection = PROGRAMS[program].judgeBook.legacyCollection;
  const [teamCards, setTeamCards] = useState<JudgeBookCard[]>([]);
  const [legacyCards, setLegacyCards] = useState<JudgeBookCard[]>([]);
  const [grants, setGrants] = useState<string[]>([]);
  const [guidelines, setGuidelines] = useState<GuidelinesMap>({});
  const [loaded, setLoaded] = useState(() => !isFirebaseConfigured());
  const [error, setError] = useState<FirestoreFailure | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!teamId || !isFirebaseConfigured()) {
      // Deliberate: no team (profile not loaded, or not on a team) means no cards, rather than a previous team's on screen.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTeamCards([]);
      setLegacyCards([]);
      setGrants([]);
      setGuidelines({});
      setError(null);
      setLoaded(true);
      return;
    }
    setLoaded(false);
    setError(null);
    let cancelled = false;
    let legacyRun = 0;
    const unsubscribe = onSnapshot(
      doc(db, teamsPath(program), teamId),
      (snap) => {
        const data = snap.exists() ? snap.data() : {};
        const rows = cardsFromTeamDoc(data.judgeBookCards, teamId);
        setTeamCards(rows);
        setGrants(judgeBookEditGrants(data.formAccessOverrides));
        setGuidelines(normalizeGuidelines(data[GUIDELINES_FIELD]));
        if (rows.length > 0) {
          legacyRun++;
          setLegacyCards([]);
          setLoaded(true);
          return;
        }
        // The array is empty: look in the legacy collection (CS behavior; only a program that has one). `legacyRun` drops a stale answer if a newer snapshot arrived.
        if (!legacyCollection) {
          setLegacyCards([]);
          setLoaded(true);
          return;
        }
        const run = ++legacyRun;
        void readLegacyCards(teamId).then((legacy) => {
          if (cancelled || run !== legacyRun) return;
          setLegacyCards(legacy);
          setLoaded(true);
        });
      },
      (err) => {
        reportFirestoreError("judge book subscription failed", err, `${teamsPath(program)}/${teamId}`);
        setError(describeFirestoreError("Couldn't load the Judge Book", err, `${teamsPath(program)}/${teamId}`));
        setTeamCards([]);
        setLegacyCards([]);
        setGrants([]);
        setGuidelines({});
        setLoaded(true);
      }
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [program, legacyCollection, teamId, attempt]);

  const cards = useMemo(() => (teamCards.length > 0 ? teamCards : legacyCards), [teamCards, legacyCards]);

  const create = useCallback(
    async (drafts: CardDraft[]): Promise<WriteResult & { added?: number }> => {
      if (!teamId || !actor) return { ok: false, message: "You need to be on a team to add cards." };
      const created = buildNewCards(drafts, { ...actor, teamId });
      if (created.length === 0) return { ok: false, message: "Add at least one card with a title/question." };
      try {
        await createCards(program, { ...actor, teamId }, created, drafts, via);
        return { ok: true, added: created.length };
      } catch (err) {
        console.error("judge book create failed:", err);
        return { ok: false, message: writeFailureMessage(err, "Unable to save Judge Book cards") };
      }
    },
    [program, teamId, actor, via]
  );

  const update = useCallback(
    async (card: JudgeBookCard, draft: CardDraft): Promise<WriteResult> => {
      if (!teamId || !actor) return { ok: false, message: "You need to be on a team to edit cards." };
      const patch = buildCardPatch(draft, actor);
      if (!patch) return { ok: false, message: "Question/title is required." };
      try {
        await updateCard(program, teamId, card, patch, draft, via);
        // A legacy card has no snapshot to refresh it, so reflect the edit locally.
        if (card.source === "legacy-collection") {
          setLegacyCards((prev) => sortJudgeBookCards(prev.map((c) => (c.id === card.id ? { ...c, ...patch } : c))));
        }
        return { ok: true };
      } catch (err) {
        console.error("judge book update failed:", err);
        return { ok: false, message: writeFailureMessage(err, "Unable to save this card") };
      }
    },
    [program, teamId, actor, via]
  );

  const remove = useCallback(
    async (card: JudgeBookCard): Promise<WriteResult> => {
      if (!teamId) return { ok: false, message: "You need to be on a team to delete cards." };
      try {
        await deleteCard(program, teamId, card, via);
        if (card.source === "legacy-collection") setLegacyCards((prev) => prev.filter((c) => c.id !== card.id));
        return { ok: true };
      } catch (err) {
        console.error("judge book delete failed:", err);
        return { ok: false, message: writeFailureMessage(err, "Unable to delete this card") };
      }
    },
    [program, teamId, via]
  );

  /** Replaces the questions of one award (T-109). The team document's snapshot brings the change back, so nothing is kept locally. */
  const saveGuidelines = useCallback(
    async (awardId: string, questions: string[]): Promise<WriteResult> => {
      if (!teamId) return { ok: false, message: "You need to be on a team to write award questions." };
      try {
        await writeGuidelines(program, teamId, awardId, questions, via);
        return { ok: true };
      } catch (err) {
        console.error("judge book guidelines failed:", err);
        return { ok: false, message: writeFailureMessage(err, "Unable to save the award questions") };
      }
    },
    [program, teamId, via]
  );

  return { cards, grants, guidelines, loaded, error, retry: () => setAttempt((n) => n + 1), create, update, remove, saveGuidelines };
}
