import { NextResponse } from "next/server";
import { FieldValue, Timestamp, type DocumentData, type DocumentReference, type Firestore } from "firebase-admin/firestore";
import { getAdminAuth, getAdminFirestore } from "@/lib/firebase/admin";
import { rosterStamp } from "@/lib/roster-stamp";
import { verifyBearerToken } from "@/lib/server/require-user";
import { isPlatformOwnerToken } from "@/lib/server/owner-admin";
import { teamAuditDoc, platformAuditDoc } from "@/lib/server/audit";
import { appBaseUrl, sendEmail } from "@/lib/server/email";
import { emailTemplates } from "@/lib/server/email-templates";
import { sanitizeLine, sanitizeText } from "@/lib/applications";
import { readTeamIdentity, teamLabel } from "@/lib/team-number";
import { PROGRAMS } from "@/config/programs";
import { DEFAULT_PROGRAM, type ProgramId } from "@/config/programs/types";
import { programPath } from "@/lib/firebase/paths";
import { parseProgram } from "@/lib/server/memberships";
import { getMembershipsEnabled } from "@/lib/server/team-settings";
import { readOwnerTransferState, writeOwnerTransfer } from "@/lib/server/membership-flows";
import { teamLabelOfDoc, teamOwnerUid, teamSnapshotOfDoc, userIsAdmin, userIsOwner } from "@/lib/memberships/flows";
import { TRANSFER_TTL_MS, canCancelTransfer, checkTransferRequest, checkTransferResponse, confirmationMatches, isRecentSignIn, isTeamOwner, readPendingTransfer } from "@/lib/team-owner";

/** A user's display name (CS `displayName`, with the app's `name` as a fallback). */
const nameOf = (u: DocumentData | undefined) => String(u?.displayName ?? u?.name ?? "");

class RouteError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * One implementation for every program: the program supplies only its collection paths and the names of the fields that hold the owner and the admin and owner
 * flags (`ProgramConfig.membership`: `ownerFields`, `userFields`). Every program mirrors ownership in the user's `isOwner`.
 */
type Ctx = {
  db: Firestore;
  program: ProgramId;
  col: (name: string) => ReturnType<Firestore["collection"]>;
  ownerField: string;
  adminField: string;
  ownerFlag: string;
  settingsUrl: string;
};

const contextOf = (db: Firestore, program: ProgramId): Ctx => {
  const m = PROGRAMS[program].membership;
  return {
    db,
    program,
    col: (name) => db.collection(programPath(program, name)),
    ownerField: m.flows.ownerFields[0] ?? "ownerUid",
    adminField: m.userFields.isAdmin,
    ownerFlag: m.userFields.isOwner,
    settingsUrl: `${appBaseUrl()}/${program}/team-settings`,
  };
};

/** No `program` means the default program (an older open page does not send one); anything else must be a known program. */
const programOf = (value: unknown) => (value === undefined || value === null ? ({ ok: true, program: DEFAULT_PROGRAM } as const) : parseProgram(value));

const teamLabelOf = (team: DocumentData) => {
  const { number } = readTeamIdentity(team);
  return number !== null ? teamLabel(number) : "your team";
};
/** The team's number as the list `confirmationMatches` / `checkTransferRequest` take (one entry: this team). */
const teamNumbersOf = (team: DocumentData): number[] => {
  const { number } = readTeamIdentity(team);
  return number !== null ? [number] : [];
};

/**
 * P20: team ownership transfer. Every change to the team's owner field (the program's first `ownerFields` entry) / `pendingTransfer` happens here (Admin SDK;
 * firestore.rules refuses both from any client), in transactions that re-check the state they depend on.
 *
 *  - request: the team owner picks an existing **admin with a verified email**, re-authenticates (a sign-in no
 *    older than 5 minutes, read from the token's `auth_time`) and types the team number. That creates one
 *    pending transfer that expires after 7 days.
 *  - accept: the recipient takes ownership. `verifiedOwnerId` changes in one transaction (plus the additive `isOwner` mirror and `isTeamAdmin` on the users); the previous owner stays an
 *    **admin** but loses the owner protections; the new owner gets them. Nothing re-asserts the old owner later
 *    (sync-roles only ever fills in an account that has no owner at all).
 *  - decline (the recipient) / cancel (the owner or whoever requested it).
 *  - force: a platform owner can transfer any account of a program for recovery (needs a reason, a re-authentication and the
 *    typed team number; logged in that account's audit log, clearly labelled, and in the platform log).
 * Expiry is lazy: an expired transfer can't be accepted and a new request simply replaces it.
 * The body may carry `program`; without it the default program is used.
 */
export async function POST(request: Request) {
  const decoded = await verifyBearerToken(request);
  if (!decoded) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  const db = getAdminFirestore();
  const adminAuth = getAdminAuth();
  if (!db || !adminAuth) return NextResponse.json({ ok: false, error: "Server isn't configured." }, { status: 503 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = typeof body?.action === "string" ? body.action : "";
  const parsed = programOf(body?.program);
  if (!parsed.ok) return NextResponse.json({ ok: false, code: parsed.code, error: parsed.error }, { status: parsed.status });
  const ctx = contextOf(db, parsed.program);

  try {
    if (action === "force") return await forceTransfer(ctx, decoded, body ?? {});

    const userSnap = await ctx.col("users").doc(decoded.uid).get();
    const teamId = userSnap.exists ? (userSnap.data()?.teamId as string | undefined) : undefined;
    if (!userSnap.exists || !teamId) throw new RouteError(403, "no-team", "You're not on a team account.");
    const user = userSnap.data()!;
    const teamRef = ctx.col("teams").doc(teamId);

    switch (action) {
      case "request":
        return await requestTransfer(ctx, decoded, user, teamId, body ?? {});
      case "accept":
      case "decline":
        return await respond(ctx, decoded, user, teamRef, action);
      case "cancel":
        return await cancel(ctx, decoded, user, teamRef);
      default:
        throw new RouteError(400, "unknown-action", "Unknown action.");
    }
  } catch (err) {
    if (err instanceof RouteError) return NextResponse.json({ ok: false, code: err.code, error: err.message }, { status: err.status });
    console.error("transfer route failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}

type Decoded = NonNullable<Awaited<ReturnType<typeof verifyBearerToken>>>;

async function requestTransfer(ctx: Ctx, decoded: Decoded, user: DocumentData, teamId: string, body: Record<string, unknown>) {
  const { db, program } = ctx;
  const adminAuth = getAdminAuth()!;
  const teamRef = ctx.col("teams").doc(teamId);
  const toUid = typeof body.toUid === "string" ? body.toUid : "";
  const targetSnap = toUid ? await ctx.col("users").doc(toUid).get() : null;
  const targetData = targetSnap?.exists && targetSnap.data()?.teamId === teamId ? targetSnap.data()! : null;
  const targetAuth = targetData ? await adminAuth.getUser(toUid).catch(() => null) : null;

  const nowMs = Date.now();
  const pending = await db.runTransaction(async (txn) => {
    const teamSnap = await txn.get(teamRef);
    if (!teamSnap.exists) throw new RouteError(404, "no-team", "Team not found.");
    const team = teamSnap.data()!;
    const check = checkTransferRequest({
      actorUid: decoded.uid,
      actorIsOwner: isTeamOwner(team, decoded.uid, userIsOwner(program, user)),
      pending: team.pendingTransfer,
      teamNumbers: teamNumbersOf(team),
      typedNumber: typeof body.confirm === "string" ? body.confirm : "",
      authTimeSeconds: decoded.auth_time,
      nowMs,
      target: targetData && targetAuth ? { uid: toUid, isAdmin: userIsAdmin(program, targetData), emailVerified: targetAuth.emailVerified } : null,
    });
    if (!check.ok) throw new RouteError(check.code === "reauth-required" ? 401 : check.code === "not-owner" ? 403 : 400, check.code, check.message);

    const id = db.collection("teamTransfers").doc().id;
    const record = {
      id,
      fromUid: decoded.uid,
      fromName: sanitizeLine(nameOf(user), 80),
      toUid,
      toName: sanitizeLine(nameOf(targetData!), 80),
      requestedAt: Timestamp.fromMillis(nowMs),
      expiresAt: Timestamp.fromMillis(nowMs + TRANSFER_TTL_MS),
    };
    txn.update(teamRef, { pendingTransfer: record });
    txn.set(ctx.col("auditLog").doc(), teamAuditDoc(teamId, decoded.uid, record.fromName, "request-ownership-transfer", { targetUid: toUid, targetName: record.toName }, null, { expiresAt: record.expiresAt }));
    return { record, team };
  });

  await sendEmail(
    emailTemplates.ownershipTransferRequested({
      to: targetAuth!.email ?? targetData!.email,
      toName: pending.record.toName,
      fromName: pending.record.fromName,
      teamLabel: teamLabelOf(pending.team),
      expiresInDays: 7,
      appUrl: ctx.settingsUrl,
    })
  ).catch(() => {});
  return NextResponse.json({ ok: true, transferId: pending.record.id });
}

async function respond(ctx: Ctx, decoded: Decoded, user: DocumentData, teamRef: DocumentReference, action: "accept" | "decline") {
  const { db, program } = ctx;
  const adminAuth = getAdminAuth()!;
  const authRecord = await adminAuth.getUser(decoded.uid).catch(() => null);
  const nowMs = Date.now();

  // Memberships (build 2): with the kill switch ON the new owner's membership becomes verified (and the old owner's loses the owner flag), in the same transaction.
  const membershipsOn = await getMembershipsEnabled(db, nowMs).catch(() => false);
  const outcome = await db.runTransaction(async (txn) => {
    const teamSnap = await txn.get(teamRef);
    if (!teamSnap.exists) throw new RouteError(404, "no-team", "Team not found.");
    const team = teamSnap.data()!;
    const check = checkTransferResponse({
      pending: team.pendingTransfer,
      uid: decoded.uid,
      nowMs,
      recipient: { isAdmin: userIsAdmin(program, user), emailVerified: authRecord?.emailVerified === true },
      forAccept: action === "accept",
    });
    if (!check.ok) throw new RouteError(check.code === "not-recipient" ? 403 : 409, check.code, check.message);
    const pending = readPendingTransfer(team.pendingTransfer)!;
    const myName = sanitizeLine(nameOf(user), 80);

    if (action === "decline") {
      txn.update(teamRef, { pendingTransfer: FieldValue.delete() });
      txn.set(ctx.col("auditLog").doc(), teamAuditDoc(teamRef.id, decoded.uid, myName, "decline-ownership-transfer", { fromUid: pending.fromUid, fromName: pending.fromName }, null, null));
      return { kind: "declined" as const };
    }

    // The request is only valid while the person who made it is still the owner (a forced recovery transfer in between voids it).
    const currentOwner = teamOwnerUid(program, team) || pending.fromUid;
    const oldOwnerRef = ctx.col("users").doc(currentOwner);
    const oldOwnerSnap = await txn.get(oldOwnerRef);
    const owners = membershipsOn ? await readOwnerTransferState(db, txn, program, teamRef.id, decoded.uid, currentOwner) : null;
    if (currentOwner !== pending.fromUid) {
      txn.update(teamRef, { pendingTransfer: FieldValue.delete() });
      throw new RouteError(409, "stale", "This request is no longer valid because the account's owner changed.");
    }

    // The owner is the program's owner field; `isOwner` is only the additive mirror, and ownership implies admin.
    txn.update(teamRef, { [ctx.ownerField]: decoded.uid, pendingTransfer: FieldValue.delete() });
    txn.update(ctx.col("users").doc(decoded.uid), { [ctx.ownerFlag]: true, [ctx.adminField]: true, ...rosterStamp() });
    if (oldOwnerSnap.exists && currentOwner !== decoded.uid) txn.update(oldOwnerRef, { [ctx.ownerFlag]: false, ...rosterStamp() }); // stays an admin
    if (owners) writeOwnerTransfer(txn, program, owners, { teamId: teamRef.id, newUid: decoded.uid, newUser: user, teamLabel: teamLabelOfDoc(team), snapshot: teamSnapshotOfDoc(program, team), nowMs });
    txn.set(
      ctx.col("auditLog").doc(),
      teamAuditDoc(teamRef.id, decoded.uid, myName, "transfer-ownership", { fromUid: currentOwner, fromName: pending.fromName, toUid: decoded.uid, toName: myName }, { [ctx.ownerField]: currentOwner }, { [ctx.ownerField]: decoded.uid })
    );
    return { kind: "accepted" as const, team, pending, oldOwnerEmail: oldOwnerSnap.exists ? (oldOwnerSnap.data()?.email as string | undefined) : undefined, myName };
  });

  if (outcome.kind === "accepted" && outcome.oldOwnerEmail) {
    await sendEmail(
      emailTemplates.ownershipTransferred({ to: outcome.oldOwnerEmail, name: outcome.pending.fromName, teamLabel: teamLabelOf(outcome.team), newOwnerName: outcome.myName, forced: false, appUrl: ctx.settingsUrl })
    ).catch(() => {});
  }
  return NextResponse.json({ ok: true, result: outcome.kind });
}

async function cancel(ctx: Ctx, decoded: Decoded, user: DocumentData, teamRef: DocumentReference) {
  await ctx.db.runTransaction(async (txn) => {
    const teamSnap = await txn.get(teamRef);
    if (!teamSnap.exists) throw new RouteError(404, "no-team", "Team not found.");
    const team = teamSnap.data()!;
    const pending = readPendingTransfer(team.pendingTransfer);
    if (!pending) throw new RouteError(409, "no-pending", "There's no pending transfer.");
    if (!canCancelTransfer(pending, decoded.uid, isTeamOwner(team, decoded.uid, userIsOwner(ctx.program, user)))) {
      throw new RouteError(403, "not-allowed", "Only the owner, or whoever requested the transfer, can cancel it.");
    }
    txn.update(teamRef, { pendingTransfer: FieldValue.delete() });
    txn.set(ctx.col("auditLog").doc(), teamAuditDoc(teamRef.id, decoded.uid, sanitizeLine(nameOf(user), 80), "cancel-ownership-transfer", { toUid: pending.toUid, toName: pending.toName }, null, null));
  });
  return NextResponse.json({ ok: true });
}

async function forceTransfer(ctx: Ctx, decoded: Decoded, body: Record<string, unknown>) {
  const { db, program } = ctx;
  if (!isPlatformOwnerToken(decoded)) throw new RouteError(403, "not-platform-owner", "Only the platform owner can force a transfer.");
  if (!isRecentSignIn(decoded.auth_time, Date.now())) throw new RouteError(401, "reauth-required", "Confirm it's you: sign in again, then retry.");
  const adminAuth = getAdminAuth()!;
  const teamId = typeof body.teamId === "string" ? body.teamId : "";
  const toUid = typeof body.toUid === "string" ? body.toUid : "";
  const reason = sanitizeText(body.reason, 500);
  if (reason.length < 3) throw new RouteError(400, "reason-required", "Give a reason for the recovery transfer.");
  if (!teamId || !toUid) throw new RouteError(400, "bad-request", "Choose an account and a new owner.");

  const teamRef = ctx.col("teams").doc(teamId);
  const targetAuth = await adminAuth.getUser(toUid).catch(() => null);
  const actor = { uid: decoded.uid, name: sanitizeLine(decoded.name ?? decoded.email ?? "Platform owner", 80) };

  const membershipsOn = await getMembershipsEnabled(db).catch(() => false);
  const done = await db.runTransaction(async (txn) => {
    const teamSnap = await txn.get(teamRef);
    if (!teamSnap.exists) throw new RouteError(404, "no-team", "That account doesn't exist.");
    const team = teamSnap.data()!;
    if (!confirmationMatches(typeof body.confirm === "string" ? body.confirm : "", teamNumbersOf(team))) {
      throw new RouteError(400, "bad-confirmation", "Type this team's number exactly to confirm.");
    }
    const targetRef = ctx.col("users").doc(toUid);
    const oldOwnerUid = teamOwnerUid(program, team) || null;
    const [targetSnap, oldSnap] = await Promise.all([txn.get(targetRef), oldOwnerUid && oldOwnerUid !== toUid ? txn.get(ctx.col("users").doc(oldOwnerUid)) : Promise.resolve(null)]);
    if (!targetSnap.exists || targetSnap.data()?.teamId !== teamId) throw new RouteError(400, "no-target", "The new owner must be a member of that account.");
    if (!targetAuth?.emailVerified) throw new RouteError(400, "unverified-email", "The new owner hasn't verified their email.");
    if (oldOwnerUid === toUid) throw new RouteError(400, "self", "They already own this account.");
    const owners = membershipsOn ? await readOwnerTransferState(db, txn, program, teamId, toUid, oldOwnerUid) : null;

    txn.update(teamRef, { [ctx.ownerField]: toUid, pendingTransfer: FieldValue.delete() }); // a pending request from the old owner is void
    txn.update(targetRef, { [ctx.ownerFlag]: true, [ctx.adminField]: true, ...rosterStamp() });
    if (oldSnap?.exists && oldOwnerUid) txn.update(ctx.col("users").doc(oldOwnerUid), { [ctx.ownerFlag]: false, ...rosterStamp() });
    if (owners) writeOwnerTransfer(txn, program, owners, { teamId, newUid: toUid, newUser: targetSnap.data(), teamLabel: teamLabelOfDoc(team), snapshot: teamSnapshotOfDoc(program, team), nowMs: Date.now() });
    const newName = sanitizeLine(nameOf(targetSnap.data()), 80);
    txn.set(
      ctx.col("auditLog").doc(),
      teamAuditDoc(teamId, actor.uid, `${actor.name} (platform owner, recovery)`, "force-transfer-ownership", { toUid, toName: newName, reason }, { [ctx.ownerField]: oldOwnerUid }, { [ctx.ownerField]: toUid })
    );
    txn.set(ctx.col("platformAuditLog").doc(), platformAuditDoc("force-transfer-ownership", actor, { teamId, toUid, fromUid: oldOwnerUid, reason, program }));
    return { team, newName, oldEmail: oldSnap?.exists ? (oldSnap.data()?.email as string | undefined) : undefined, oldName: oldSnap?.exists ? nameOf(oldSnap.data()) : undefined };
  });

  const label = teamLabelOf(done.team);
  if (targetAuth?.email) await sendEmail(emailTemplates.ownershipTransferred({ to: targetAuth.email, name: done.newName, teamLabel: label, newOwnerName: done.newName, forced: true, appUrl: ctx.settingsUrl })).catch(() => {});
  if (done.oldEmail) await sendEmail(emailTemplates.ownershipTransferred({ to: done.oldEmail, name: done.oldName ?? "", teamLabel: label, newOwnerName: done.newName, forced: true, appUrl: ctx.settingsUrl })).catch(() => {});
  return NextResponse.json({ ok: true });
}

