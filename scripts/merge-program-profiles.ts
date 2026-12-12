/**
 * T-050: gives every person ONE profile, in the shared (root) `profiles` collection, from the profiles they saved in another program's own
 * `profiles` collection (under that program's Firestore prefix, `programs/<id>/profiles`). NEVER run by the build, the tests or a deploy. It copies a profile when the person has no
 * shared one and replaces the shared one when the other program's copy was saved more recently (`lib/profile/merge-plan.ts`); it never deletes
 * anything (the old copies stay until the owner removes them). It runs against whatever project the credentials name: take a managed Firestore
 * export first, run the dry run, then apply. Run it BEFORE shipping the app version that reads the shared profile (T-050), and deploy the
 * profile rules with that version.
 *
 *   Dry run (the default; reads the other program's profiles and the matching shared ones, writes nothing):
 *     npm run profiles:merge
 *   Apply (needs --confirm-project equal to the credentials' project):
 *     npm run profiles:merge -- --apply --confirm-project=<project id>
 *   Options: --max=<documents written this run, default 500>
 *
 * Environment (a service account; names only here, never put values in a file): CS_ADMIN_PROJECT_ID, CS_ADMIN_CLIENT_EMAIL, CS_ADMIN_PRIVATE_KEY.
 * Reads: one per other-program profile plus one per matching shared profile. Writes: one per copied or replaced profile.
 */
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { PROGRAM_IDS } from "../config/programs/types";
import { programPath, sharedProfilesPath } from "../lib/firebase/paths";
import { UsageError, readCredentials } from "../lib/firestore-export/args";
import { assertConfirmedProject } from "../lib/membership-backfill/args";
import { planProfileMerge, profileFields, type ProfileCopy } from "../lib/profile/merge-plan";

function parseArgs(argv: string[]): { apply: boolean; confirmProject: string | null; max: number } {
  let apply = false;
  let confirmProject: string | null = null;
  let max = 500;
  for (const a of argv) {
    if (a === "--apply") apply = true;
    else if (a.startsWith("--confirm-project=")) confirmProject = a.slice("--confirm-project=".length) || null;
    else if (a.startsWith("--max=")) {
      max = Number(a.slice("--max=".length));
      if (!Number.isInteger(max) || max < 1) throw new UsageError("--max must be a whole number of at least 1.");
    } else throw new UsageError(`Unknown option ${a}`);
  }
  return { apply, confirmProject, max };
}

function millis(v: unknown): number | null {
  return v instanceof Timestamp ? v.toMillis() : null;
}

async function main(): Promise<number> {
  const o = parseArgs(process.argv.slice(2));
  const { projectId, clientEmail, privateKey } = readCredentials(process.env);
  console.log(`Project: ${projectId}`);
  console.log(`Service account: ${clientEmail}`);
  console.log(o.apply ? "MODE: APPLY (shared profiles will be written)." : "MODE: dry run (nothing is written).");
  if (o.apply) assertConfirmedProject(o.confirmProject, projectId); // nothing is read or written before this passes

  let app;
  try {
    app = initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) }, `merge-profiles-${Date.now()}`);
  } catch {
    throw new UsageError("The service-account credentials could not be used. Check the three CS_ADMIN_* variables (the key is never printed).");
  }
  const db = getFirestore(app);
  const sharedPath = sharedProfilesPath();
  let written = 0;

  for (const program of PROGRAM_IDS) {
    const path = programPath(program, "profiles");
    if (path === sharedPath) continue; // the shared collection itself
    const snap = await db.collection(path).get();
    const others: ProfileCopy[] = snap.docs.map((d) => ({ uid: d.id, updatedAtMs: millis(d.get("updatedAt")), data: d.data() }));
    const refs = others.map((p) => db.collection(sharedPath).doc(p.uid));
    const sharedDocs = refs.length > 0 ? await db.getAll(...refs) : [];
    const shared = new Map<string, ProfileCopy>(sharedDocs.filter((d) => d.exists).map((d) => [d.id, { uid: d.id, updatedAtMs: millis(d.get("updatedAt")), data: d.data() ?? {} }]));
    const plan = planProfileMerge(others, shared);
    const count = (a: string) => plan.filter((p) => p.action === a).length;
    console.log(`${path}: ${others.length} profiles; copy ${count("copy")}, replace ${count("replace")}, keep ${count("keep")}.`);
    if (!o.apply) continue;

    const byUid = new Map(others.map((p) => [p.uid, p]));
    for (const step of plan) {
      if (step.action === "keep") continue;
      if (written >= o.max) {
        console.log(`Stopped at --max=${o.max}; run again to continue (finished profiles are kept).`);
        return 0;
      }
      await db.collection(sharedPath).doc(step.uid).set(profileFields(byUid.get(step.uid)!.data));
      written += 1;
    }
  }
  console.log(o.apply ? `Done: ${written} shared profiles written.` : "Dry run finished: nothing was written.");
  return 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    console.error(`merge-program-profiles: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
);
