/**
 * T-236 backfill: one name per person on every program's user document, and the sign-in email on the other program's user documents (owner decision 2026-12-08; the
 * rule is `lib/profile/one-name.ts`, the same one the sign-in sync applies). OWNER-RUN ONLY: never run by the build, the tests, a deploy or a session.
 * It only UPDATES documents that exist (never creates or deletes one) and only the fields that differ: the default program's `displayName`, the other program's `name`
 * and `email`, and a shared profile's `displayName` never (the backfill chooses no new name). Take a managed Firestore export first.
 *
 *   Dry run (the default; reads, prints counts and the first changes, writes nothing):
 *     npm run backfill:identity
 *   Apply (needs --confirm-project equal to the credentials' project):
 *     npm run backfill:identity -- --apply --confirm-project=<project id> --max-writes=2000
 *
 * Reads: every other-program user document, every shared profile, the default-program user document of each of those people, and their Auth email (Admin Auth,
 * 100 per call; no Firestore read). Writes: one update per changed document, in batches of 400. Environment (names only): CS_ADMIN_PROJECT_ID, CS_ADMIN_CLIENT_EMAIL,
 * CS_ADMIN_PRIVATE_KEY.
 */
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, type DocumentReference } from "firebase-admin/firestore";
import { DEFAULT_PROGRAM, PROGRAM_IDS, type ProgramId } from "../config/programs/types";
import { programPath, sharedProfilesPath } from "../lib/firebase/paths";
import { UsageError, readCredentials } from "../lib/firestore-export/args";
import { assertConfirmedProject } from "../lib/membership-backfill/args";
import { identityWrites, type IdentityState } from "../lib/profile/one-name";
import { rosterStamp } from "../lib/roster-stamp";

const BATCH = 400;
const text = (value: unknown): string => (typeof value === "string" ? value : "");
// Every path through `lib/firebase/paths.ts`, like the app.
const usersOf = (program: ProgramId) => programPath(program, "users");

function parseArgs(argv: string[]) {
  let apply = false;
  let confirm: string | null = null;
  let maxWrites = 2000;
  for (const arg of argv) {
    if (arg === "--apply") apply = true;
    else if (arg.startsWith("--confirm-project=")) confirm = arg.slice("--confirm-project=".length);
    else if (arg.startsWith("--max-writes=")) maxWrites = Number(arg.slice("--max-writes=".length));
    else throw new UsageError(`Unknown option ${arg}`);
  }
  if (!Number.isInteger(maxWrites) || maxWrites < 1) throw new UsageError("--max-writes must be a whole number above 0.");
  return { apply, confirm, maxWrites };
}

async function main(): Promise<number> {
  const o = parseArgs(process.argv.slice(2));
  const { projectId, clientEmail, privateKey } = readCredentials(process.env);
  console.log(`Project: ${projectId}`);
  console.log(o.apply ? "MODE: APPLY (documents will be updated)." : "MODE: dry run (nothing is written).");
  if (o.apply) assertConfirmedProject(o.confirm, projectId);

  const app = initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) }, `backfill-identity-${Date.now()}`);
  const db = getFirestore(app);
  const auth = getAuth(app);
  const others = PROGRAM_IDS.filter((p) => p !== DEFAULT_PROGRAM);

  const otherDocs = new Map<string, Map<string, { ref: DocumentReference; name: string; email: string }>>();
  const uids = new Set<string>();
  for (const program of others) {
    const snap = await db.collection(usersOf(program)).get();
    const byUid = new Map<string, { ref: DocumentReference; name: string; email: string }>();
    for (const d of snap.docs) {
      byUid.set(d.id, { ref: d.ref, name: text(d.get("name")), email: text(d.get("email")) });
      uids.add(d.id);
    }
    otherDocs.set(program, byUid);
    console.log(`${program}: ${byUid.size} user documents`);
  }
  const profiles = new Map<string, string>();
  for (const d of (await db.collection(sharedProfilesPath()).get()).docs) {
    profiles.set(d.id, text(d.get("displayName")));
    if (text(d.get("displayName")).trim()) uids.add(d.id);
  }
  console.log(`Shared profiles: ${profiles.size}; people to check: ${uids.size}`);

  const list = [...uids];
  const roots = new Map<string, { ref: DocumentReference; displayName: string; name: string }>();
  for (let i = 0; i < list.length; i += 100) {
    const refs = list.slice(i, i + 100).map((uid) => db.doc(`${usersOf(DEFAULT_PROGRAM)}/${uid}`));
    for (const s of await db.getAll(...refs)) if (s.exists) roots.set(s.id, { ref: s.ref, displayName: text(s.get("displayName")), name: text(s.get("name")) });
  }
  const emails = new Map<string, string>();
  for (let i = 0; i < list.length; i += 100) {
    const result = await auth.getUsers(list.slice(i, i + 100).map((uid) => ({ uid })));
    for (const u of result.users) if (u.email) emails.set(u.uid, u.email);
  }

  const updates: { ref: DocumentReference; data: Record<string, string>; label: string }[] = [];
  const counts = { rootName: 0, otherName: 0, otherEmail: 0 };
  for (const uid of list) {
    const root = roots.get(uid) ?? null;
    let rootQueued = false;
    for (const program of others) {
      const other = otherDocs.get(program)?.get(uid) ?? null;
      const state: IdentityState = { sharedDisplayName: profiles.has(uid) ? (profiles.get(uid) ?? "") : null, root: root ? { displayName: root.displayName, name: root.name } : null, other: other ? { name: other.name, email: other.email } : null };
      const writes = identityWrites(state, { email: emails.get(uid) ?? null });
      if (writes.root && root && !rootQueued) {
        updates.push({ ref: root.ref, data: { displayName: writes.root.displayName }, label: `${uid} ${DEFAULT_PROGRAM} displayName` });
        counts.rootName += 1;
        rootQueued = true;
      }
      if (writes.other && other) {
        updates.push({ ref: other.ref, data: writes.other as Record<string, string>, label: `${uid} ${program} ${Object.keys(writes.other).join("+")}` });
        if (writes.other.name !== undefined) counts.otherName += 1;
        if (writes.other.email !== undefined) counts.otherEmail += 1;
      }
    }
  }
  console.log(`Changes: ${updates.length} documents (${DEFAULT_PROGRAM} names ${counts.rootName}, other-program names ${counts.otherName}, other-program emails ${counts.otherEmail}).`);
  for (const u of updates.slice(0, 20)) console.log(`  ${u.label}`); // uids and field names only: never a name or an email
  if (!o.apply) return 0;
  if (updates.length > o.maxWrites) throw new UsageError(`${updates.length} updates exceed --max-writes=${o.maxWrites}; nothing was written.`);
  for (let i = 0; i < updates.length; i += BATCH) {
    const batch = db.batch();
    for (const u of updates.slice(i, i + BATCH)) batch.update(u.ref, { ...u.data, ...rosterStamp() });
    await batch.commit();
    console.log(`Wrote ${Math.min(i + BATCH, updates.length)} of ${updates.length}`);
  }
  return 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    console.error(`backfill-identity: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
);
