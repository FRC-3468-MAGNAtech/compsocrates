import "server-only";
import { rosterStamp } from "@/lib/roster-stamp";
import { createHash } from "node:crypto";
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
import { DEMO_CLAIM, DEMO_MODE_MS, DEMO_SESSION_MS, demoModeJoins, demoModeOn, demoUidFor } from "@/lib/demo/demo-sign-in";

/**
 * T-393: the server half of the demo sign-in (see `lib/demo/demo-sign-in.ts`). One site-wide collection, written and read only here (the Firestore rules'
 * catch-all denies clients): `demoSessions/{adminUid}`, the admin's current demo (the Demo account, the end time, the team in each program) and the demo
 * mode switch (`modeUntil`, `modeProgram`). The Demo account (`demo_<adminUid>`) is a Firebase Auth user with no email or password; it can sign in ONLY
 * through a one-time token minted here. Its user document in each program where the admin has a team puts it on that team with the Test Account role (its
 * saves stay out of real numbers, T-288). Ending a demo (by the admin, or when the time is up) takes it off the team, revokes its sign-in and disables it.
 * (`demoRequests` held the typed codes, removed 2026-12-14; old documents there are only ever deleted, through the person-data registry.)
 */

const SESSIONS = "demoSessions";
const HOUR_MS = 60 * 60 * 1000;
export const DEMO_REDEEMS_PER_IP_HOUR = 10;
export const DEMO_REDEEMS_PER_HOUR = 100;
const DEMO_NAME = "Demo";
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const ok = (body: Record<string, unknown> = {}): FlowResult => ({ status: 200, body: { ok: true, ...body } });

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

type AdminInput = { program?: unknown; action?: unknown };
const ACTIONS = ["status", "end", "mode-on", "mode-off"] as const;

/** Account Settings > Demo sign-in: `status`, `end`, and (the platform owner only) `mode-on` / `mode-off`. Team admins only. */
export async function demoAdminFlow(db: Firestore, adminAuth: Auth, actor: Actor, input: AdminInput, nowMs: number = Date.now()): Promise<FlowResult> {
  return runFlow(async () => {
    const parsed = parseProgram(input.program);
    if (!parsed.ok) return flowFail(parsed.status, parsed.code, parsed.error);
    const action = input.action;
    if (!(ACTIONS as readonly unknown[]).includes(action)) return flowFail(400, "invalid_action", "Unknown action.");
    const myDoc = (await db.doc(`${programPath(parsed.program, "users")}/${actor.uid}`).get()).data();
    if (!pointerOf(myDoc) || !userIsAdmin(parsed.program, myDoc)) return flowFail(403, "not_admin", "Only a team admin can manage demo sign-in.");

    const sessionRef = db.collection(SESSIONS).doc(actor.uid);
    const sessionData = (await sessionRef.get()).data();
    const session = readSession(sessionData);
    const live = session && !session.endedAt ? session : null;
    // Demo mode (owner, 2026-12-14): the platform owner only, because the home page sparkle is one switch for the whole site.
    const modeOf = (until: unknown) => (actor.isPlatformOwner ? { canUse: true, until: demoModeOn(until, nowMs) ? until : null } : null);
    // A demo whose time is up is tidied away the next time its admin looks (the rules and the server already refuse it).
    if (live && nowMs >= live.demoUntil) await endSession(db, adminAuth, actor, live, "time-up", nowMs);
    const active = live && nowMs < live.demoUntil ? live : null;

    if (action === "mode-on" || action === "mode-off") {
      if (!actor.isPlatformOwner) return flowFail(403, "not_owner", "Only the site owner can turn on demo mode.");
      const modeUntil = action === "mode-on" ? nowMs + DEMO_MODE_MS : null;
      await sessionRef.set({ modeUntil, modeProgram: parsed.program }, { merge: true });
      return ok({ active: !!active, demoUntil: active?.demoUntil ?? null, mode: modeOf(modeUntil) });
    }
    if (action === "end") {
      if (active) await endSession(db, adminAuth, actor, active, "ended", nowMs);
      return ok({ active: false, demoUntil: null, mode: modeOf(sessionData?.modeUntil) });
    }
    return ok({ active: !!active, demoUntil: active?.demoUntil ?? null, mode: modeOf(sessionData?.modeUntil) });
  });
}

/**
 * Starts a demo for `actor` (any live one of theirs ends first): the Demo account joins the actor's team in every program where they have one. Returns the
 * Demo account and its end time.
 */
async function beginDemo(
  db: Firestore,
  adminAuth: Auth,
  actor: Actor,
  myProgram: ProgramId,
  myDoc: Record<string, unknown> | undefined,
  active: SessionDoc | null,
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
  batch.set(db.collection(SESSIONS).doc(actor.uid), { demoUid, demoUntil, teams: teams.map(({ program, teamId }) => ({ program, teamId })), startedAt: nowMs, endedAt: null }, { merge: true });
  await batch.commit();
  return { demoUid, demoUntil };
}

/**
 * Demo mode (owner, 2026-12-14): the home page sparkle, with no code and no phone. Anonymous, so it is rate limited by (hashed) address and in total. It works only while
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
    const { demoUid, demoUntil } = await beginDemo(db, adminAuth, actor, parsed.program, approverDoc, live, nowMs);
    const token = await adminAuth.createCustomToken(demoUid, { [DEMO_CLAIM]: demoUntil });
    return ok({ state: "ready", token, demoUntil });
  });
}
