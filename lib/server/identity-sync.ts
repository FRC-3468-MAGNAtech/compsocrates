import "server-only";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { rosterStamp } from "@/lib/roster-stamp";
import { DEFAULT_PROGRAM, PROGRAM_IDS, type ProgramId } from "@/config/programs/types";
import { programPath, sharedProfilesPath } from "@/lib/firebase/paths";
import { hasIdentityWrites, identityWrites, type IdentityState } from "@/lib/profile/one-name";
import { plainAvatar } from "@/lib/avatar/model";
import type { AvatarChoice } from "@/lib/profile/config";
import { parseAvatar, sanitizeDisplayName } from "@/lib/profile/model";
import { flowFail, runFlow, type Actor, type FlowResult } from "@/lib/server/membership-flows";
import { consumeRateLimit } from "@/lib/server/rate-limit";

/**
 * T-236: keeps one name per person on every program's user document, and the sign-in email on the other programs' user documents (owner decision 2026-12-08; the rule
 * is `lib/profile/one-name.ts`). Admin SDK only: the cross-program write never depends on a client rule, and the other program's `email` is server-written only (its
 * rules keep it unchanged).
 *
 * Reads: the shared profile and each program's user document (three documents with two programs). Writes: only the fields that differ, on documents that exist, in one
 * batch. Nothing is created. Called at sign-in (`/api/auth/sync-roles`, never blocking it) and after a person changes their name or profile (`/api/user/identity-sync`).
 */

const OTHER_PROGRAMS = PROGRAM_IDS.filter((p) => p !== DEFAULT_PROGRAM);
const sameAvatar = (a: AvatarChoice, b: AvatarChoice) => JSON.stringify(plainAvatar(a)) === JSON.stringify(plainAvatar(b));
const text = (value: unknown): string => (typeof value === "string" ? value : "");

/** `preferredName` (T-324): sent after the person saves it ("" clears it); left out, nothing is written for it. */
export type IdentitySyncInput = { uid: string; email?: string | null; newName?: string | null; preferredName?: string };
export type IdentitySyncResult = { changed: boolean; fields: string[] };

export async function syncIdentity(db: Firestore, input: IdentitySyncInput): Promise<IdentitySyncResult> {
  const userPath = (program: ProgramId) => `${programPath(program, "users")}/${input.uid}`;
  const profileRef = db.doc(`${sharedProfilesPath()}/${input.uid}`);
  const rootRef = db.doc(userPath(DEFAULT_PROGRAM));
  const otherRefs = OTHER_PROGRAMS.map((program) => ({ program, ref: db.doc(userPath(program)) }));
  const [profileSnap, rootSnap, ...otherSnaps] = await Promise.all([profileRef.get(), rootRef.get(), ...otherRefs.map((o) => o.ref.get())]);

  const profile = profileSnap.exists ? (profileSnap.data() ?? {}) : null;
  const rootData = rootSnap.exists ? (rootSnap.data() ?? {}) : null;
  const base: Omit<IdentityState, "other"> = {
    sharedDisplayName: profile ? text(profile.displayName) : null,
    root: rootData ? { displayName: text(rootData.displayName), name: text(rootData.name) } : null,
  };

  const batch = db.batch();
  const fields: string[] = [];
  let rootDone = false;
  const states = otherRefs.map((o, i) => {
    const snap = otherSnaps[i];
    const data = snap.exists ? (snap.data() ?? {}) : null;
    return { ...o, other: data ? { name: text(data.name), email: text(data.email) } : null };
  });
  // With no other-program document the shared and root names still converge.
  for (const s of states.length > 0 ? states : [{ program: DEFAULT_PROGRAM, ref: null, other: null }]) {
    const writes = identityWrites({ ...base, other: s.other }, { email: input.email, newName: input.newName });
    if (!hasIdentityWrites(writes)) continue;
    if (!rootDone) {
      if (writes.profile) {
        batch.update(profileRef, { displayName: writes.profile.displayName });
        fields.push("profile.displayName");
      }
      if (writes.root) {
        batch.update(rootRef, { displayName: writes.root.displayName, ...rosterStamp() });
        fields.push(`${DEFAULT_PROGRAM}.displayName`);
      }
      rootDone = true;
    }
    if (writes.other && s.ref) {
      batch.update(s.ref, { ...writes.other, ...rosterStamp() });
      for (const key of Object.keys(writes.other)) fields.push(`${s.program}.${key}`);
    }
  }
  // T-259: the picture lives on the ONE shared profile, but a profile save mirrors it only onto the current program's user document, which is what the
  // sidebar and the roster show. Put the profile's choice on every program's user document that exists and differs.
  if (profile && profile.avatar !== undefined) {
    const wanted = plainAvatar(parseAvatar(profile.avatar));
    const docs: { program: ProgramId; ref: typeof rootRef; data: Record<string, unknown> | null }[] = [
      { program: DEFAULT_PROGRAM, ref: rootRef, data: rootData },
      ...otherRefs.map((o, i) => ({ program: o.program, ref: o.ref, data: otherSnaps[i].exists ? (otherSnaps[i].data() ?? {}) : null })),
    ];
    for (const d of docs) {
      if (!d.data) continue; // nothing is created
      if (d.data.avatar !== undefined && sameAvatar(parseAvatar(d.data.avatar), wanted)) continue;
      batch.update(d.ref, { avatar: wanted, ...rosterStamp() });
      fields.push(`${d.program}.avatar`);
    }
  }
  if (input.preferredName !== undefined) {
    // T-324: the same preferred name on every program's user document that exists (nothing is created); an empty one removes the field.
    const wanted = sanitizeDisplayName(input.preferredName);
    const docs = [{ program: DEFAULT_PROGRAM, ref: rootRef, data: rootData }, ...otherRefs.map((o, i) => ({ program: o.program, ref: o.ref, data: otherSnaps[i].exists ? (otherSnaps[i].data() ?? {}) : null }))];
    for (const d of docs) {
      if (!d.data) continue;
      const stored = text(d.data.preferredName).trim();
      if (stored === wanted && (wanted !== "" || d.data.preferredName === undefined)) continue;
      batch.update(d.ref, { preferredName: wanted === "" ? FieldValue.delete() : wanted, ...rosterStamp() });
      fields.push(`${d.program}.preferredName`);
    }
    // T-394: the person's membership snapshots (the memberships switch) carry the preferred name too; the legal `name` on them is unchanged.
    for (const program of PROGRAM_IDS) {
      const mems = await db.collection(programPath(program, "memberships")).where("uid", "==", input.uid).limit(50).get();
      for (const m of mems.docs) {
        const stored = text(m.data().preferredName).trim();
        if (stored === wanted && (wanted !== "" || m.data().preferredName === undefined)) continue;
        batch.update(m.ref, { preferredName: wanted === "" ? FieldValue.delete() : wanted, ...rosterStamp() });
        fields.push(`${program}.memberships.preferredName`);
      }
    }
  }
  if (fields.length === 0) return { changed: false, fields };
  await batch.commit();
  return { changed: true, fields };
}

export const IDENTITY_SYNCS_PER_HOUR = 30;
const HOUR_MS = 60 * 60 * 1000;

/** The route's flow: rate limited per person, then `syncIdentity` for the caller with the token's email and the name they chose (if any). */
export async function identitySyncFlow(db: Firestore, actor: Actor, body: { name?: unknown; preferredName?: unknown }, nowMs: number = Date.now()): Promise<FlowResult> {
  return runFlow(async () => {
    if (body.name !== undefined && typeof body.name !== "string") return flowFail(400, "invalid_name", "The name could not be read.");
    if (body.preferredName !== undefined && typeof body.preferredName !== "string") return flowFail(400, "invalid_name", "The preferred name could not be read.");
    const limit = await consumeRateLimit(db, `identity-sync_${actor.uid}`, IDENTITY_SYNCS_PER_HOUR, HOUR_MS, nowMs);
    if (!limit.allowed) return flowFail(429, "rate_limited", "Too many requests. Try again later.");
    const result = await syncIdentity(db, { uid: actor.uid, email: actor.email ?? null, newName: typeof body.name === "string" ? body.name : null, ...(typeof body.preferredName === "string" ? { preferredName: body.preferredName } : {}) });
    return { status: 200, body: { ok: true, ...result } };
  });
}
