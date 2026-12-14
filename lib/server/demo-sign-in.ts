import "server-only";
import { rosterStamp } from "@/lib/roster-stamp";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { PROGRAMS } from "@/config/programs";
import { PROGRAM_IDS, type ProgramId } from "@/config/programs/types";
import { programPath } from "@/lib/firebase/paths";
import { pointerOf } from "@/lib/memberships/model";
import { userIsAdmin } from "@/lib/memberships/flows";
import { DEFAULT_ROLE_ID, TEST_ACCOUNT_ROLE } from "@/lib/roles";
import { teamAuditDoc } from "@/lib/server/audit";
import { flowFail, runFlow, type Actor, type FlowResult } from "@/lib/server/membership-flows";
import { parseProgram } from "@/lib/server/memberships";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import {
  DEMO_CLAIM,
  DEMO_PREPARED_CODE_LENGTH,
  DEMO_MODE_MS,
  DEMO_PREPARED_MS,
  DEMO_REQUEST_MS,
  DEMO_SESSION_MS,
  demoCodeFromBytes,
  demoModeJoins,
  demoModeOn,
  demoPollState,
  demoPreparedRedeemable,
  demoRequestApprovable,
  demoUidFor,
  normalizeDemoCode,
  type DemoRequestDoc,
} from "@/lib/demo/demo-sign-in";

/**
 * T-393: the server half of the demo sign-in (see `lib/demo/demo-sign-in.ts` for the flow). Site-wide collections, written and read only here
 * (the Firestore rules' catch-all denies clients):
 *  - `demoRequests/{id}`: a code shown on a demo computer, the hash of the secret only that computer holds, and once approved the approver and the end time.
 *  - `demoSessions/{approverUid}`: the approver's current demo (the Demo account, the end time, the team in each program), so they can see and end it.
 * The Demo account (`demo_<approverUid>`) is a Firebase Auth user with no email or password; it can sign in ONLY through a one-time token minted here.
 * Or (owner, 2026-12-14) the admin PREPARES a code ahead of time (`status: "prepared"`, 36 hours at most, one use, one per admin): the demo computer types it
 * once and is signed in, no phone step. It is rate limited like the shown codes, and a guess has about 1 in 150 billion odds.
 * Its user document in each program where the approver has a team puts it on that team with the Test Account role (every page but the Admin Panel; its saves
 * stay out of real numbers, T-288). Ending a demo (by the approver, or when the time is up) takes it off the team, revokes its sign-in and disables it.
 */

const REQUESTS = "demoRequests";
const SESSIONS = "demoSessions";
const HOUR_MS = 60 * 60 * 1000;
export const DEMO_REQUESTS_PER_IP_HOUR = 20;
export const DEMO_REQUESTS_PER_HOUR = 200;
export const DEMO_APPROVALS_PER_HOUR = 30;
export const DEMO_REDEEMS_PER_IP_HOUR = 10;
export const DEMO_REDEEMS_PER_HOUR = 100;
const DEMO_NAME = "Demo";
const ID = /^[A-Za-z0-9]{10,40}$/;

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const ok = (body: Record<string, unknown> = {}): FlowResult => ({ status: 200, body: { ok: true, ...body } });

function sameSecret(secret: string, storedHash: unknown): boolean {
  if (typeof storedHash !== "string") return false;
  const a = Buffer.from(sha(secret), "hex");
  const b = Buffer.from(storedHash, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

type StoredRequest = DemoRequestDoc & { secretHash?: string; demoUid?: string; approverUid?: string; program?: unknown };
const STATUSES = ["approved", "claimed", "prepared", "cancelled"] as const;

function readRequest(data: Record<string, unknown> | undefined): StoredRequest | null {
  if (!data || typeof data.code !== "string" || typeof data.expiresAt !== "number") return null;
  const status = (STATUSES as readonly unknown[]).includes(data.status) ? (data.status as StoredRequest["status"]) : "pending";
  return {
    code: data.code,
    status,
    createdAt: typeof data.createdAt === "number" ? data.createdAt : 0,
    expiresAt: data.expiresAt,
    demoUntil: typeof data.demoUntil === "number" ? data.demoUntil : undefined,
    secretHash: typeof data.secretHash === "string" ? data.secretHash : undefined,
    demoUid: typeof data.demoUid === "string" ? data.demoUid : undefined,
    approverUid: typeof data.approverUid === "string" ? data.approverUid : undefined,
    program: data.program,
  };
}

/** The demo computer asks for a code. Anonymous, so it is rate limited by (hashed) address and in total. */
export async function startDemoRequest(db: Firestore, ip: string, nowMs: number = Date.now()): Promise<FlowResult> {
  return runFlow(async () => {
    const perIp = await consumeRateLimit(db, `demo-request_${sha(`demo:${ip}`).slice(0, 32)}`, DEMO_REQUESTS_PER_IP_HOUR, HOUR_MS, nowMs);
    if (!perIp.allowed) return flowFail(429, "rate_limited", "Too many demo codes from here. Try again later.");
    const total = await consumeRateLimit(db, "demo-request_all", DEMO_REQUESTS_PER_HOUR, HOUR_MS, nowMs);
    if (!total.allowed) return flowFail(429, "rate_limited", "Too many demo codes right now. Try again later.");
    const code = demoCodeFromBytes(randomBytes(8));
    const secret = randomBytes(24).toString("hex");
    const ref = db.collection(REQUESTS).doc();
    // stamps rosterChangedAt: not a user or membership doc (the demo request)
    await ref.set({ code, status: "pending", secretHash: sha(secret), createdAt: nowMs, expiresAt: nowMs + DEMO_REQUEST_MS });
    return ok({ requestId: ref.id, code, secret, expiresAt: nowMs + DEMO_REQUEST_MS });
  });
}

/** The demo computer asks whether its code was approved. Once it was, the ONE answer that says "ready" carries the sign-in token; later answers say "used". */
export async function pollDemoRequest(db: Firestore, adminAuth: Auth, input: { requestId?: unknown; secret?: unknown }, nowMs: number = Date.now()): Promise<FlowResult> {
  return runFlow(async () => {
    const requestId = typeof input.requestId === "string" && ID.test(input.requestId) ? input.requestId : null;
    const secret = typeof input.secret === "string" && input.secret.length <= 100 ? input.secret : null;
    if (!requestId || !secret) return flowFail(400, "invalid_request", "That demo code is not valid.");
    const ref = db.collection(REQUESTS).doc(requestId);
    return db.runTransaction(async (txn) => {
      const doc = readRequest((await txn.get(ref)).data());
      if (!doc || !sameSecret(secret, doc.secretHash)) return flowFail(404, "not_found", "That demo code is not valid.");
      const state = demoPollState(doc, nowMs);
      if (state !== "ready") return ok({ state });
      if (!doc.demoUid || typeof doc.demoUntil !== "number") return ok({ state: "expired" });
      const token = await adminAuth.createCustomToken(doc.demoUid, { [DEMO_CLAIM]: doc.demoUntil });
      // stamps rosterChangedAt: not a user or membership doc (the demo request)
      txn.update(ref, { status: "claimed", claimedAt: nowMs });
      return ok({ state, token, demoUntil: doc.demoUntil });
    });
  });
}

type SessionDoc = { demoUid: string; demoUntil: number; teams: { program: ProgramId; teamId: string }[]; endedAt?: number };

function readSession(data: Record<string, unknown> | undefined): SessionDoc | null {
  if (!data || typeof data.demoUid !== "string" || typeof data.demoUntil !== "number") return null;
  const teams = Array.isArray(data.teams)
    ? data.teams.filter((t): t is { program: ProgramId; teamId: string } => !!t && typeof t === "object" && (PROGRAM_IDS as readonly string[]).includes((t as { program?: string }).program ?? "") && typeof (t as { teamId?: unknown }).teamId === "string")
    : [];
  return { demoUid: data.demoUid, demoUntil: data.demoUntil, teams, endedAt: typeof data.endedAt === "number" ? data.endedAt : undefined };
}

/** The Demo account's user document fields in one program: on the approver's team, a match scout with the Test Account role, never an admin. No unit list: it sees all of the team's. */
export function demoUserDoc(program: ProgramId, teamId: string): Record<string, unknown> {
  const m = PROGRAMS[program].membership;
  const doc: Record<string, unknown> = {
    teamId,
    [m.userFields.role]: DEFAULT_ROLE_ID,
    [m.userFields.secondaryRoles]: [TEST_ACCOUNT_ROLE],
    [m.userFields.isAdmin]: false,
    [m.userFields.isOwner]: false,
    profileComplete: true,
    profileVisibility: "private",
    demoAccount: true,
  };
  if (m.userFields.roles) doc[m.userFields.roles] = [DEFAULT_ROLE_ID, TEST_ACCOUNT_ROLE];
  for (const field of m.nameFields) doc[field] = DEMO_NAME;
  return doc;
}

/** Takes the Demo account off its teams and out of service. Safe to repeat. `reason` goes on the audit entries. */
async function endSession(db: Firestore, adminAuth: Auth, actor: Actor, session: SessionDoc, reason: "ended" | "time-up", nowMs: number): Promise<void> {
  await adminAuth.revokeRefreshTokens(session.demoUid).catch(() => undefined);
  await adminAuth.updateUser(session.demoUid, { disabled: true }).catch(() => undefined);
  const batch = db.batch();
  for (const { program, teamId } of session.teams) {
    batch.set(db.doc(`${programPath(program, "users")}/${session.demoUid}`), { teamId: "", ...rosterStamp() }, { merge: true });
    batch.set(db.collection(programPath(program, "auditLog")).doc(), teamAuditDoc(teamId, actor.uid, actor.name, "end-demo", { reason, demoUntil: session.demoUntil }, null, null));
  }
  batch.set(db.collection(SESSIONS).doc(actor.uid), { endedAt: nowMs }, { merge: true });
  await batch.commit();
}

type AdminInput = { program?: unknown; action?: unknown; code?: unknown };
const ACTIONS = ["status", "approve", "end", "prepare", "cancel-prepared", "mode-on", "mode-off"] as const;

/** Account Settings > Demo sign-in: `status`, `approve` (with the code from the demo computer) or `end`. Team admins only. */
export async function demoAdminFlow(db: Firestore, adminAuth: Auth, actor: Actor, input: AdminInput, nowMs: number = Date.now()): Promise<FlowResult> {
  return runFlow(async () => {
    const parsed = parseProgram(input.program);
    if (!parsed.ok) return flowFail(parsed.status, parsed.code, parsed.error);
    const action = input.action;
    if (!(ACTIONS as readonly unknown[]).includes(action)) return flowFail(400, "invalid_action", "Unknown action.");
    const myDoc = (await db.doc(`${programPath(parsed.program, "users")}/${actor.uid}`).get()).data();
    if (!pointerOf(myDoc) || !userIsAdmin(parsed.program, myDoc)) return flowFail(403, "not_admin", "Only a team admin can start a demo sign-in.");

    const sessionRef = db.collection(SESSIONS).doc(actor.uid);
    const sessionData = (await sessionRef.get()).data();
    const session = readSession(sessionData);
    const live = session && !session.endedAt ? session : null;
    // Demo mode (owner, 2026-12-14): the platform owner only, because the home page sparkle is one switch for the whole site.
    const modeOf = (until: unknown) => (actor.isPlatformOwner ? { canUse: true, until: demoModeOn(until, nowMs) ? until : null } : null);
    // A demo whose time is up is tidied away the next time its admin looks (the rules and the server already refuse it).
    if (live && nowMs >= live.demoUntil) await endSession(db, adminAuth, actor, live, "time-up", nowMs);
    const active = live && nowMs < live.demoUntil ? live : null;

    if (action === "status") {
      const prepared = await preparedOf(db, actor.uid, nowMs);
      return ok({ active: !!active, demoUntil: active?.demoUntil ?? null, prepared: prepared ? { code: prepared.code, expiresAt: prepared.expiresAt } : null, mode: modeOf(sessionData?.modeUntil) });
    }
    if (action === "mode-on" || action === "mode-off") {
      if (!actor.isPlatformOwner) return flowFail(403, "not_owner", "Only the site owner can turn on demo mode.");
      const modeUntil = action === "mode-on" ? nowMs + DEMO_MODE_MS : null;
      await sessionRef.set({ modeUntil, modeProgram: parsed.program }, { merge: true });
      return ok({ active: !!active, demoUntil: active?.demoUntil ?? null, mode: modeOf(modeUntil) });
    }
    if (action === "prepare" || action === "cancel-prepared") {
      // One prepared code per admin: a new one (or Cancel) retires the old one.
      const old = await preparedOf(db, actor.uid, nowMs);
      // stamps rosterChangedAt: not a user or membership doc (the demo request)
      if (old) await old.ref.update({ status: "cancelled", cancelledAt: nowMs });
      if (action === "cancel-prepared") return ok({ active: !!active, demoUntil: active?.demoUntil ?? null, prepared: null });
      const limit = await consumeRateLimit(db, `demo-approve_${actor.uid}`, DEMO_APPROVALS_PER_HOUR, HOUR_MS, nowMs);
      if (!limit.allowed) return flowFail(429, "rate_limited", "Too many tries. Try again later.");
      const code = demoCodeFromBytes(randomBytes(DEMO_PREPARED_CODE_LENGTH), DEMO_PREPARED_CODE_LENGTH);
      const expiresAt = nowMs + DEMO_PREPARED_MS;
      // stamps rosterChangedAt: not a user or membership doc (the demo request)
      await db.collection(REQUESTS).doc().set({ code, status: "prepared", approverUid: actor.uid, program: parsed.program, createdAt: nowMs, expiresAt });
      return ok({ active: !!active, demoUntil: active?.demoUntil ?? null, prepared: { code, expiresAt } });
    }
    if (action === "end") {
      if (active) await endSession(db, adminAuth, actor, active, "ended", nowMs);
      return ok({ active: false, demoUntil: null });
    }

    const code = normalizeDemoCode(input.code);
    if (!code) return flowFail(400, "invalid_code", "Type the 6-character code shown on the demo computer.");
    const limit = await consumeRateLimit(db, `demo-approve_${actor.uid}`, DEMO_APPROVALS_PER_HOUR, HOUR_MS, nowMs);
    if (!limit.allowed) return flowFail(429, "rate_limited", "Too many tries. Try again later.");
    const matches = await db.collection(REQUESTS).where("code", "==", code).limit(5).get();
    const target = matches.docs.find((d) => demoRequestApprovable(readRequest(d.data()), nowMs));
    if (!target) return flowFail(404, "code_not_found", "No demo computer is waiting with that code. Codes last 10 minutes: reload the demo page for a new one.");

    const { demoUntil } = await beginDemo(db, adminAuth, actor, parsed.program, myDoc, active, target.ref, (demoUid, until) => ({ status: "approved", approverUid: actor.uid, demoUid, demoUntil: until, approvedAt: nowMs }), nowMs);
    return ok({ active: true, demoUntil });
  });
}

/**
 * Starts a demo for `actor` (any live one of theirs ends first): the Demo account joins the actor's team in every program where they have one, and the
 * request doc gets `requestPatch`. Returns the Demo account and its end time.
 */
async function beginDemo(
  db: Firestore,
  adminAuth: Auth,
  actor: Actor,
  myProgram: ProgramId,
  myDoc: Record<string, unknown> | undefined,
  active: SessionDoc | null,
  requestRef: FirebaseFirestore.DocumentReference,
  requestPatch: (demoUid: string, demoUntil: number) => Record<string, unknown>,
  nowMs: number
): Promise<{ demoUid: string; demoUntil: number }> {
  // The teams the Demo account joins: the approver's team in every program where they have one.
  const teams: { program: ProgramId; teamId: string }[] = [];
  for (const program of PROGRAM_IDS) {
    const doc = program === myProgram ? myDoc : (await db.doc(`${programPath(program, "users")}/${actor.uid}`).get()).data();
    const teamId = pointerOf(doc);
    if (teamId) teams.push({ program, teamId });
  }

  if (active) await endSession(db, adminAuth, actor, active, "ended", nowMs);
  const demoUid = demoUidFor(actor.uid);
  try {
    await adminAuth.getUser(demoUid);
    await adminAuth.updateUser(demoUid, { disabled: false, displayName: DEMO_NAME });
  } catch {
    await adminAuth.createUser({ uid: demoUid, displayName: DEMO_NAME, disabled: false });
  }
  const demoUntil = nowMs + DEMO_SESSION_MS;
  const batch = db.batch();
  for (const t of teams) {
    batch.set(db.doc(`${programPath(t.program, "users")}/${demoUid}`), { ...demoUserDoc(t.program, t.teamId), ...rosterStamp() }, { merge: true });
    batch.set(db.collection(programPath(t.program, "auditLog")).doc(), teamAuditDoc(t.teamId, actor.uid, actor.name, "start-demo", { demoUntil }, null, null));
  }
  // Merged, so the demo mode switch on the same doc is kept.
  batch.set(db.collection(SESSIONS).doc(actor.uid), { demoUid, demoUntil, teams: teams.map(({ program, teamId }) => ({ program, teamId })), startedAt: nowMs, requestId: requestRef.id, endedAt: null }, { merge: true });
  // stamps rosterChangedAt: not a user or membership doc (the demo request)
  batch.update(requestRef, requestPatch(demoUid, demoUntil));
  await batch.commit();
  return { demoUid, demoUntil };
}

/** The admin's prepared code that can still be typed in (at most one), or null. */
async function preparedOf(db: Firestore, uid: string, nowMs: number): Promise<{ ref: FirebaseFirestore.DocumentReference; code: string; expiresAt: number } | null> {
  const mine = await db.collection(REQUESTS).where("approverUid", "==", uid).limit(20).get();
  for (const d of mine.docs) {
    const doc = readRequest(d.data());
    if (doc && demoPreparedRedeemable(doc, nowMs)) return { ref: d.ref, code: doc.code, expiresAt: doc.expiresAt };
  }
  return null;
}

/**
 * The demo computer types a prepared code. Anonymous, so it is rate limited by (hashed) address and in total. The code is used up in a transaction
 * first (two computers typing it at once: only one gets in), then the demo starts as if its admin had approved it, and the answer carries the token.
 */
export async function redeemPreparedCode(db: Firestore, adminAuth: Auth, ip: string, input: { code?: unknown }, nowMs: number = Date.now()): Promise<FlowResult> {
  return runFlow(async () => {
    const perIp = await consumeRateLimit(db, `demo-redeem_${sha(`demo:${ip}`).slice(0, 32)}`, DEMO_REDEEMS_PER_IP_HOUR, HOUR_MS, nowMs);
    if (!perIp.allowed) return flowFail(429, "rate_limited", "Too many tries from here. Try again later.");
    const total = await consumeRateLimit(db, "demo-redeem_all", DEMO_REDEEMS_PER_HOUR, HOUR_MS, nowMs);
    if (!total.allowed) return flowFail(429, "rate_limited", "Too many tries right now. Try again later.");
    const code = normalizeDemoCode(input.code, DEMO_PREPARED_CODE_LENGTH);
    const notFound = flowFail(404, "code_not_found", "That demo code isn't valid. It works once, and only until the time shown when it was prepared.");
    if (!code) return notFound;
    const matches = await db.collection(REQUESTS).where("code", "==", code).limit(5).get();
    const target = matches.docs.find((d) => demoPreparedRedeemable(readRequest(d.data()), nowMs));
    if (!target) return notFound;
    const claimed = await db.runTransaction(async (txn) => {
      const doc = readRequest((await txn.get(target.ref)).data());
      if (!doc || !demoPreparedRedeemable(doc, nowMs) || !doc.approverUid) return null;
      // stamps rosterChangedAt: not a user or membership doc (the demo request)
      txn.update(target.ref, { status: "claimed", claimedAt: nowMs });
      return doc;
    });
    if (!claimed?.approverUid) return notFound;
    const parsed = parseProgram(claimed.program);
    if (!parsed.ok) return notFound;
    // The admin who prepared it must still be an admin on a team.
    const approverDoc = (await db.doc(`${programPath(parsed.program, "users")}/${claimed.approverUid}`).get()).data();
    if (!pointerOf(approverDoc) || !userIsAdmin(parsed.program, approverDoc)) return notFound;
    const nameField = PROGRAMS[parsed.program].membership.nameFields[0];
    const actor: Actor = { uid: claimed.approverUid, name: (nameField && typeof approverDoc?.[nameField] === "string" ? (approverDoc[nameField] as string) : "") || "A team admin", isPlatformOwner: false };
    const session = readSession((await db.collection(SESSIONS).doc(actor.uid).get()).data());
    const live = session && !session.endedAt ? session : null;
    const { demoUid, demoUntil } = await beginDemo(db, adminAuth, actor, parsed.program, approverDoc, live, target.ref, (uid, until) => ({ demoUid: uid, demoUntil: until }), nowMs);
    const token = await adminAuth.createCustomToken(demoUid, { [DEMO_CLAIM]: demoUntil });
    return ok({ state: "ready", token, demoUntil });
  });
}

/**
 * Demo mode (owner, 2026-12-14): the home page sparkle, with no code and no phone. Anonymous, so it is rate limited like a typed code. It works only while
 * the platform owner's switch is on (36 hours at most). A click while a demo is running joins it (same Demo account and end time), so a second click,
 * by anyone, never signs the presenter out; otherwise it starts a fresh hour.
 */
export async function redeemDemoMode(db: Firestore, adminAuth: Auth, ip: string, nowMs: number = Date.now()): Promise<FlowResult> {
  return runFlow(async () => {
    const perIp = await consumeRateLimit(db, `demo-redeem_${sha(`demo:${ip}`).slice(0, 32)}`, DEMO_REDEEMS_PER_IP_HOUR, HOUR_MS, nowMs);
    if (!perIp.allowed) return flowFail(429, "rate_limited", "Too many tries from here. Try again later.");
    const total = await consumeRateLimit(db, "demo-redeem_all", DEMO_REDEEMS_PER_HOUR, HOUR_MS, nowMs);
    if (!total.allowed) return flowFail(429, "rate_limited", "Too many tries right now. Try again later.");
    const off = flowFail(404, "demo_off", "Demo mode is off.");
    const on = await db.collection(SESSIONS).where("modeUntil", ">", nowMs).limit(2).get();
    if (on.size !== 1) return off;
    const modeDoc = on.docs[0];
    const data = modeDoc.data();
    if (!demoModeOn(data.modeUntil, nowMs)) return off;
    const parsed = parseProgram(data.modeProgram);
    if (!parsed.ok) return off;
    const approverUid = modeDoc.id;
    const approverDoc = (await db.doc(`${programPath(parsed.program, "users")}/${approverUid}`).get()).data();
    if (!pointerOf(approverDoc) || !userIsAdmin(parsed.program, approverDoc)) return off;
    const session = readSession(data);
    const live = session && !session.endedAt ? session : null;
    if (live && demoModeJoins(live, nowMs)) {
      const token = await adminAuth.createCustomToken(live.demoUid, { [DEMO_CLAIM]: live.demoUntil });
      return ok({ state: "ready", token, demoUntil: live.demoUntil });
    }
    const nameField = PROGRAMS[parsed.program].membership.nameFields[0];
    const actor: Actor = { uid: approverUid, name: (nameField && typeof approverDoc?.[nameField] === "string" ? (approverDoc[nameField] as string) : "") || "A team admin", isPlatformOwner: false };
    const { demoUid, demoUntil } = await beginDemo(db, adminAuth, actor, parsed.program, approverDoc, live, modeDoc.ref, () => ({ modeUsedAt: nowMs }), nowMs);
    const token = await adminAuth.createCustomToken(demoUid, { [DEMO_CLAIM]: demoUntil });
    return ok({ state: "ready", token, demoUntil });
  });
}
