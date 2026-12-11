import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { rosterStamp } from "@/lib/roster-stamp";
import type { CsRecord, CsUserDoc } from "@/data/cs/types";
import { buildBaseUserDoc, ownerUidOfTeam } from "@/data/cs/join-requests";
import { toEpochMs } from "@/data/cs/util";
import { isAdminFromCsUser } from "@/data/cs/users";
import { isOwnerUid } from "@/lib/server/owner-admin";
import { chooseBootstrapOwner } from "@/lib/team-owner";
import { applyPendingApprovalForUser } from "@/lib/server/join-requests";
import { readPointerRoster } from "@/lib/server/team-roster";
import { DEFAULT_PROGRAM } from "@/config/programs/types";

export type SyncRolesInput = {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
  /** Whether the email is in RELEASE_OWNER_EMAILS (server env). */
  isOwnerEmail: boolean;
  /** The caller's current custom claims (`platformOwner`, `admin`, and the pre-P20 `owner`). */
  claims: { platformOwner?: unknown; admin?: unknown; owner?: unknown };
  setClaims: (claims: { platformOwner: boolean; admin: boolean }) => Promise<void>;
  /** Platform owner uids; defaults to RELEASE_OWNER_UIDS (server env). */
  ownerUids?: readonly string[];
};

export type SyncRolesResult = { changed: boolean; ownerPendingVerification?: boolean; attached?: boolean };

/**
 * The team-owner bootstrap (P20), on CS fields: an account whose team has no `verifiedOwnerId` (or the app's `ownerUid`) yet gets one:
 * a member already carrying the app `isOwner` mirror (the earliest created), else a signing-in platform owner who is a member.
 * Runs only while the owner is absent, inside a transaction that re-checks, so it can never take ownership back after a transfer.
 */
async function bootstrapTeamOwner(db: Firestore, teamId: string, caller: { uid: string; isPlatformOwner: boolean }): Promise<boolean> {
  const teamRef = db.collection("teams").doc(teamId);
  const firstLook = await teamRef.get();
  if (!firstLook.exists || ownerUidOfTeam(firstLook.data() as CsRecord)) return false;
  // The owner bootstrap works on user documents (it writes the owner flag there), so it reads the pointer side of the roster seam: the same single query as before.
  const membersSnap = { docs: (await readPointerRoster(db, DEFAULT_PROGRAM, teamId)).map((r) => ({ id: r.uid, data: () => r.data })) };
  return db.runTransaction(async (txn) => {
    const teamSnap = await txn.get(teamRef);
    if (!teamSnap.exists || ownerUidOfTeam(teamSnap.data() as CsRecord)) return false;
    const users = membersSnap.docs.map((d) => {
      const data = d.data() as CsUserDoc;
      return { uid: d.id, isOwner: data.isOwner === true, createdAtMs: toEpochMs(data.createdAt) };
    });
    const choice = chooseBootstrapOwner({ users, caller });
    if (!choice.ownerUid) return false;
    txn.update(teamRef, { verifiedOwnerId: choice.ownerUid });
    const chosen = users.find((u) => u.uid === choice.ownerUid);
    if (chosen && !chosen.isOwner) txn.update(db.collection("users").doc(choice.ownerUid), { isOwner: true, isTeamAdmin: true, ...rosterStamp() });
    for (const uid of choice.demoteUids) txn.update(db.collection("users").doc(uid), { isOwner: false, ...rosterStamp() });
    return true;
  });
}

/**
 * Called after every sign-in (lib/auth.tsx). CS-shaped (users have `isTeamAdmin`, `teamId`; teams have `verifiedOwnerId`):
 *  - applies an approved join request whose profile write never landed (`profileSyncPending`), CS's `syncApprovedJoinRequest`;
 *  - grants the platform-owner mirror (`isPlatformOwner`, additive) and the `platformOwner`/`admin` claims: a platform owner is
 *    a uid in RELEASE_OWNER_UIDS, or a VERIFIED email in RELEASE_OWNER_EMAILS. Admin (`isTeamAdmin`), once granted, is never auto-revoked;
 *  - attaches a platform owner who has no profile to the only team that exists;
 *  - bootstraps `verifiedOwnerId` for an ownerless team.
 * It never writes `role`, `roles`, `teamId` (except the owner attach) or any field it does not own, so `encryptedUserData` and
 * the rest survive (D10).
 */
export async function syncRolesForCaller(db: Firestore, input: SyncRolesInput): Promise<SyncRolesResult> {
  const { uid } = input;
  const csOwner = input.ownerUids ? input.ownerUids.includes(uid) : isOwnerUid(uid);
  // A uid cannot be spoofed; an email can, until it is verified.
  const platformOwner = csOwner || (input.emailVerified && input.isOwnerEmail);
  // Only a platform owner is granted admin automatically (CS has no "preset admin emails"): every other admin is made by an admin.
  const wantsAdmin = platformOwner;

  const approvalApplied = await applyPendingApprovalForUser(db, uid);

  if (!input.emailVerified && !csOwner) {
    // Nothing is granted, but say so (FIX2): the owner would otherwise just see controls silently missing.
    return { changed: approvalApplied, ownerPendingVerification: input.isOwnerEmail };
  }

  const userRef = db.collection("users").doc(uid);
  const userSnap = await userRef.get();

  if (!userSnap.exists) {
    // Owner convenience: a platform owner landing with no profile yet and exactly one team in existence is attached to it
    // (as an admin), no join code needed. Anyone else goes through Finish Setup (request to join, or apply).
    if (!platformOwner) return { changed: approvalApplied, attached: false };
    const teamsSnap = await db.collection("teams").limit(2).get();
    if (teamsSnap.size !== 1) return { changed: approvalApplied, attached: false };
    const team = teamsSnap.docs[0];
    await userRef.set({
      ...buildBaseUserDoc({ uid, email: input.email ?? "", displayName: input.name ?? "" }, Date.now()),
      teamId: team.id,
      isTeamAdmin: true,
      isPlatformOwner: true,
      ...rosterStamp(),
    });
    await input.setClaims({ platformOwner: true, admin: true });
    await bootstrapTeamOwner(db, team.id, { uid, isPlatformOwner: true });
    return { changed: true, attached: true };
  }

  const data = (userSnap.data() ?? {}) as CsUserDoc;
  const currentIsPlatformOwner = data.isPlatformOwner === true;
  const currentIsAdmin = isAdminFromCsUser(data);
  const nextIsAdmin = currentIsAdmin || wantsAdmin;

  const patch: Record<string, unknown> = {};
  if (platformOwner !== currentIsPlatformOwner) patch.isPlatformOwner = platformOwner;
  if (nextIsAdmin !== currentIsAdmin) patch.isTeamAdmin = true;

  // Team owner: CS's `verifiedOwnerId` is authoritative. Keep the additive `isOwner` mirror on the caller's own doc in step with it
  // (legacy CS teams have the field but no mirror, and a stale mirror must not keep owner protections after a transfer).
  const teamId = typeof data.teamId === "string" ? data.teamId.trim().toUpperCase() : "";
  const teamSnap = teamId ? await db.collection("teams").doc(teamId).get() : null;
  const teamOwner = teamSnap?.exists ? ownerUidOfTeam(teamSnap.data() as CsRecord) : "";
  if (teamOwner) {
    const isOwnerNow = teamOwner === uid;
    if (isOwnerNow !== (data.isOwner === true)) patch.isOwner = isOwnerNow;
    if (isOwnerNow && !currentIsAdmin) patch.isTeamAdmin = true;
  }
  const firestoreChanged = Object.keys(patch).length > 0;
  if (firestoreChanged) await userRef.set({ ...patch, ...rosterStamp() }, { merge: true });

  // `owner` is the pre-P20 claim: it must go, so a stale token can't keep acting as an owner anywhere.
  const claimsChanged = Boolean(input.claims.platformOwner) !== platformOwner || Boolean(input.claims.admin) !== nextIsAdmin || input.claims.owner !== undefined;
  if (claimsChanged) await input.setClaims({ platformOwner, admin: nextIsAdmin });

  const bootstrapped = teamId && teamSnap?.exists && !teamOwner && !approvalApplied ? await bootstrapTeamOwner(db, teamId, { uid, isPlatformOwner: platformOwner }) : false;

  return { changed: approvalApplied || firestoreChanged || claimsChanged || bootstrapped };
}
