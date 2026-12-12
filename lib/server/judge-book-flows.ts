import "server-only";
import type { DocumentData, Firestore } from "firebase-admin/firestore";
import { PROGRAMS } from "@/config/programs";
import { programPath } from "@/lib/firebase/paths";
import { GUIDELINES_FIELD, questionsProblem, setAwardQuestions } from "@/lib/judge-book/guidelines";
import {
  addCardsToRaw,
  buildCardPatch,
  buildNewCards,
  canEditGuidelines,
  canEditJudgeBook,
  judgeBookEditGrants,
  removeCardFromRaw,
  updateCardInRaw,
  type CardDraft,
  type JudgeBookEditor,
} from "@/lib/judge-book/model";
import { userIsAdmin } from "@/lib/memberships/flows";
import { MembershipError, membershipKey, pointerOf, readMembership, readRoleSnapshot, type ProgramId } from "@/lib/memberships/model";
import { normalizeLegacyRole, withCoachPowers, type RoleId } from "@/lib/roles";
import { coachPowersIn, pageAccessDocPath } from "@/lib/server/coach-powers";
import { runFlow, type Actor, type FlowResult } from "@/lib/server/membership-flows";
import { parseProgram } from "@/lib/server/memberships";
import { consumeRateLimit } from "@/lib/server/rate-limit";

/**
 * Judge Book writes for people the rules do not let write the team document (T-108) and the award guidelines (T-109).
 *
 * The Judge Book lives in the team document (`judgeBookCards[]`, `judgeBookGuidelines`), which the Firestore rules let only a team admin or the owner write. A Judge Awards
 * member, a Team Coach or Team Mentor, or a member the team granted `judge-book-edit` is an editor in the app but cannot write it from the browser. This flow does the write
 * for them with the Admin SDK, AFTER deciding by what the SERVER holds: the caller's user document (when the team is their active team) or their active membership of it.
 * Nothing about identity or roles is read from the body; the author fields of a card come from the verified caller.
 *
 * It does NOT depend on the memberships kill switch (the pointer on the user document is enough), reuses the pure card functions of `lib/judge-book/model.ts`, and works
 * on the raw array so a row or field it does not know survives. ONE implementation for both programs: `program` only picks the paths and field names.
 */

const HOUR_MS = 60 * 60 * 1000;
/** Writes one account may make in an hour (cards and guidelines together). */
export const JUDGE_BOOK_WRITES_PER_HOUR = 240;
export const JUDGE_BOOK_LIMITS = { cardsPerRequest: 200, prompt: 2000, answer: 20000, imageUrl: 2000, awardsPerCard: 40, awardId: 100, cardId: 128, docChars: 900_000 } as const;

const ok = (body: Record<string, unknown> = {}): FlowResult => ({ status: 200, body: { ok: true, ...body } });
const bad = (code: string, message: string) => new MembershipError(400, code, message);

export type JudgeBookInput = { program?: unknown; teamId?: unknown; action?: unknown; cards?: unknown; cardId?: unknown; draft?: unknown; awardId?: unknown; questions?: unknown };

export type JudgeBookRequest =
  | { action: "create"; drafts: CardDraft[] }
  | { action: "update"; cardId: string; draft: CardDraft }
  | { action: "delete"; cardId: string }
  | { action: "guidelines"; awardId: string; questions: string[] };

function textField(row: Record<string, unknown>, key: string, max: number, required: boolean): string {
  const value = row[key];
  if (value === undefined || value === null) {
    if (required) throw bad("invalid_card", "A card needs a question or title.");
    return "";
  }
  if (typeof value !== "string") throw bad("invalid_card", "A card's text must be text.");
  if (value.length > max) throw bad("invalid_card", `A card's ${key === "prompt" ? "question" : key === "imageUrl" ? "image link" : "answer"} is too long.`);
  return value;
}

/** One draft from the body, strictly: wrong types and over-long text are refused (400), never cut. */
export function parseDraft(value: unknown): CardDraft {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw bad("invalid_card", "That card is not valid.");
  const row = value as Record<string, unknown>;
  const awards = row.awards;
  if (awards !== undefined && awards !== null) {
    if (!Array.isArray(awards) || awards.some((id) => typeof id !== "string" || id.length > JUDGE_BOOK_LIMITS.awardId)) throw bad("invalid_card", "A card's awards must be a list of award ids.");
    if (awards.length > JUDGE_BOOK_LIMITS.awardsPerCard) throw bad("invalid_card", "A card has too many awards.");
  }
  return {
    prompt: textField(row, "prompt", JUDGE_BOOK_LIMITS.prompt, true),
    answer: textField(row, "answer", JUDGE_BOOK_LIMITS.answer, false),
    imageUrl: textField(row, "imageUrl", JUDGE_BOOK_LIMITS.imageUrl, false),
    awards: Array.isArray(awards) ? (awards as string[]) : [],
  };
}

function cleanId(value: unknown, code: string, message: string, max: number): string {
  const id = typeof value === "string" ? value.trim() : "";
  if (!id || id.includes("/") || id.length > max) throw bad(code, message);
  return id;
}

/** The body to a typed request. Throws a 400 `MembershipError` for anything else. */
export function parseRequest(input: JudgeBookInput): JudgeBookRequest {
  switch (input.action) {
    case "create": {
      if (!Array.isArray(input.cards) || input.cards.length === 0) throw bad("invalid_card", "Add at least one card.");
      if (input.cards.length > JUDGE_BOOK_LIMITS.cardsPerRequest) throw bad("invalid_card", `At most ${JUDGE_BOOK_LIMITS.cardsPerRequest} cards can be added at once.`);
      return { action: "create", drafts: input.cards.map(parseDraft) };
    }
    case "update":
      return { action: "update", cardId: cleanId(input.cardId, "invalid_card", "Missing card.", JUDGE_BOOK_LIMITS.cardId), draft: parseDraft(input.draft) };
    case "delete":
      return { action: "delete", cardId: cleanId(input.cardId, "invalid_card", "Missing card.", JUDGE_BOOK_LIMITS.cardId) };
    case "guidelines": {
      const problem = questionsProblem(input.questions);
      if (problem) throw bad("invalid_guidelines", problem);
      return { action: "guidelines", awardId: cleanId(input.awardId, "unknown_award", "Missing award.", JUDGE_BOOK_LIMITS.awardId), questions: input.questions as string[] };
    }
    default:
      throw bad("invalid_action", "Unknown action.");
  }
}

export type Standing = { editor: JudgeBookEditor; name: string };

/**
 * The caller's standing on the team by what the server holds, or null when they are not on it: the user document counts when its `teamId` pointer IS this team (the
 * normal case), otherwise an ACTIVE membership of the team does. A platform owner who is not on the team has no standing (as in the role-edit flow).
 */
export function standingOnTeam(program: ProgramId, uid: string, teamId: string, user: DocumentData | undefined, membership: DocumentData | undefined): Standing | null {
  let snapshot: ReturnType<typeof readRoleSnapshot>;
  let isAdmin: boolean;
  let name: string;
  if (pointerOf(user) === teamId) {
    snapshot = readRoleSnapshot(program, user);
    isAdmin = userIsAdmin(program, user);
    // The first of the program's name fields that holds text (FRC: `displayName`, then `name`).
    name = PROGRAMS[program].membership.nameFields.map((field) => (typeof user?.[field] === "string" ? (user[field] as string).trim() : "")).find(Boolean) ?? "";
  } else {
    const m = readMembership(membership);
    if (!m || m.status !== "active" || m.teamId !== teamId || m.uid !== uid) return null;
    snapshot = m;
    isAdmin = m.isAdmin === true;
    name = m.name;
  }
  const primaryRole: RoleId | undefined = snapshot.role ? normalizeLegacyRole(snapshot.role) : undefined;
  const secondaryRoles = [...(snapshot.roles ?? []), ...(snapshot.secondaryRoles ?? [])].filter((role): role is string => typeof role === "string").map((role) => normalizeLegacyRole(role));
  return { editor: { uid, isAdmin, primaryRole, secondaryRoles }, name };
}

const configuredAwardIds = (program: ProgramId): string[] => PROGRAMS[program].judgeBook.groups.flatMap((group) => group.awards.map((award) => award.id));

/** `POST /api/team/judge-book`: one card or guidelines change by a Judge Book editor, written with the Admin SDK in ONE transaction on the latest team document. */
export async function judgeBookWrite(db: Firestore, actor: Actor, input: JudgeBookInput, nowMs: number = Date.now()): Promise<FlowResult> {
  return runFlow(async () => {
    const parsed = parseProgram(input.program);
    if (!parsed.ok) throw new MembershipError(parsed.status, parsed.code, parsed.error);
    const program = parsed.program;
    const teamId = cleanId(input.teamId, "invalid_team", "That team id is not valid.", 128);
    const request = parseRequest(input);
    const key = membershipKey(teamId, actor.uid);
    if (!key.ok) throw bad("invalid_team", "That team id is not valid.");
    const limit = await consumeRateLimit(db, `judge-book_${actor.uid}`, JUDGE_BOOK_WRITES_PER_HOUR, HOUR_MS, nowMs);
    if (!limit.allowed) throw new MembershipError(429, "rate_limited", "Too many changes in a short time. Try again in a while.");

    const teamRef = db.doc(`${programPath(program, "teams")}/${teamId}`);
    const userRef = db.doc(`${programPath(program, "users")}/${actor.uid}`);
    const membershipRef = db.doc(`${programPath(program, "memberships")}/${key.id}`);
    const pageAccessRef = db.doc(pageAccessDocPath(program, teamId));

    return db.runTransaction(async (txn): Promise<FlowResult> => {
      const [teamSnap, userSnap, memSnap, accessSnap] = await Promise.all([txn.get(teamRef), txn.get(userRef), txn.get(membershipRef), txn.get(pageAccessRef)]);
      if (!teamSnap.exists) throw new MembershipError(404, "no_team", "That team was not found.");
      const onTeam = standingOnTeam(program, actor.uid, teamId, userSnap.exists ? userSnap.data() : undefined, memSnap.exists ? memSnap.data() : undefined);
      if (!onTeam) throw new MembershipError(403, "not_a_member", "You are not on that team.");
      // T-221: a Team Mentor whose Team Coach powers an admin turned off edits like a Match Scout.
      const standing = { ...onTeam, editor: withCoachPowers(onTeam.editor, coachPowersIn(accessSnap.exists ? accessSnap.data() : undefined, actor.uid)) };
      const team = teamSnap.data() ?? {};
      const who = { uid: actor.uid, name: standing.name || actor.name };

      if (request.action === "guidelines") {
        if (!canEditGuidelines(standing.editor)) throw new MembershipError(403, "not_guidelines_editor", "Only a team admin, Team Coach or Team Mentor can write the award questions.");
        const existing = team[GUIDELINES_FIELD];
        const known = configuredAwardIds(program).includes(request.awardId) || (!!existing && typeof existing === "object" && request.awardId in (existing as Record<string, unknown>));
        if (!known) throw bad("unknown_award", "That award is not in this program's list.");
        // `update` replaces the whole map, which is what lets an award with no questions left disappear (a merge-write could not remove a key).
        txn.update(teamRef, { [GUIDELINES_FIELD]: setAwardQuestions(existing, request.awardId, request.questions) });
        return ok({ action: "guidelines", awardId: request.awardId });
      }

      if (!canEditJudgeBook(standing.editor, judgeBookEditGrants(team.formAccessOverrides))) {
        throw new MembershipError(403, "not_editor", "Only a team admin, Team Coach, Team Mentor, Judge Awards member or a member granted Judge Book access can change cards.");
      }
      const raw = team.judgeBookCards;
      let next: unknown[];
      let added = 0;
      if (request.action === "create") {
        const created = buildNewCards(request.drafts, { ...who, teamId }, nowMs);
        if (created.length === 0) throw bad("invalid_card", "Add at least one card with a title/question.");
        added = created.length;
        next = addCardsToRaw(raw, created);
      } else if (request.action === "update") {
        const patch = buildCardPatch(request.draft, who, nowMs);
        if (!patch) throw bad("invalid_card", "Question/title is required.");
        const result = updateCardInRaw(raw, request.cardId, patch);
        if (!result.found) throw new MembershipError(404, "card_not_found", "That card no longer exists. Reload the Judge Book.");
        next = result.rows;
      } else {
        next = removeCardFromRaw(raw, request.cardId);
      }
      if (JSON.stringify(next).length > JUDGE_BOOK_LIMITS.docChars) throw new MembershipError(413, "book_full", "The Judge Book is full. Delete some cards first.");
      txn.update(teamRef, { judgeBookCards: next, judgeBookUpdatedAt: nowMs });
      return ok({ action: request.action, ...(request.action === "create" ? { added } : {}) });
    });
  });
}
