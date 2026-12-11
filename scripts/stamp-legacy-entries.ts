/**
 * T-277: writes each team's id onto its old scouting rows (rows saved with an empty `teamId`), so the app can stop looking them up by the roster's
 * `scoutId` / `scoutName` (about 1,640 reads every time it does). NEVER run by the build, the tests or a deploy. The rows a team gets are exactly the
 * ones the app already shows that team (`legacyEntryRows`, lib/server/snapshot-datasets.ts); a row found for two or more teams is left alone and listed
 * (lib/legacy-stamp/plan.ts). Only the `teamId` field is written; nothing is deleted. It runs against whatever project the credentials name: take a managed
 * Firestore export first, run the dry run, read its list, then apply. Run it again any time: a stamped row is no longer found.
 *
 *   Dry run (the default; reads, writes nothing):
 *     npm run entries:stamp-legacy
 *   Apply (needs --confirm-project equal to the credentials' project):
 *     npm run entries:stamp-legacy -- --apply --confirm-project=<project id>
 *   Options: --max=<rows written this run, default 500>
 *
 * Environment (a service account; names only here, never put values in a file): CS_ADMIN_PROJECT_ID, CS_ADMIN_CLIENT_EMAIL, CS_ADMIN_PRIVATE_KEY.
 * Reads: the teams list, then per team its roster and the two lookups (about 1,700 for a team the size of the largest today); apply adds one read per
 * row written (each is re-checked inside a transaction, so a row stamped or deleted since the dry run is skipped). Writes: one per stamped row.
 */
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { DEFAULT_PROGRAM } from "../config/programs/types";
import { programPath } from "../lib/firebase/paths";
import { UsageError, readCredentials } from "../lib/firestore-export/args";
import { assertConfirmedProject } from "../lib/membership-backfill/args";
import { legacyEntryRows, snapshotSpec } from "../lib/server/snapshot-datasets";
import { isUnstamped, planLegacyStamp, stampCounts, type FoundRow } from "../lib/legacy-stamp/plan";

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

async function main(): Promise<number> {
  const o = parseArgs(process.argv.slice(2));
  const { projectId, clientEmail, privateKey } = readCredentials(process.env);
  console.log(`Project: ${projectId}`);
  console.log(`Service account: ${clientEmail}`);
  console.log(o.apply ? "MODE: APPLY (teamId will be written onto old scouting rows)." : "MODE: dry run (nothing is written).");
  if (o.apply) assertConfirmedProject(o.confirmProject, projectId); // nothing is read or written before this passes

  // Only the program whose old rows can lack a team has any (the other program's rows always carry one).
  const program = DEFAULT_PROGRAM;
  const spec = snapshotSpec(program).entries;
  if (!spec.legacy) {
    console.log("This program has no old unstamped rows; nothing to do.");
    return 0;
  }

  let app;
  try {
    app = initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) }, `stamp-legacy-${Date.now()}`);
  } catch {
    throw new UsageError("The service-account credentials could not be used. Check the three CS_ADMIN_* variables (the key is never printed).");
  }
  const db = getFirestore(app);
  const collection = programPath(program, spec.collection);

  const teams = await db.collection(programPath(program, "teams")).select().get();
  console.log(`Teams: ${teams.size}`);
  const found = new Map<string, FoundRow[]>();
  for (const team of teams.docs) {
    const rows = (await legacyEntryRows(db, program, spec.collection, team.id)) as FoundRow[];
    found.set(team.id, rows);
  }

  const plan = planLegacyStamp(found);
  const counts = stampCounts(plan);
  for (const team of teams.docs) {
    const n = counts.get(team.id) ?? 0;
    if (n > 0) console.log(`  ${team.id}: ${n} rows to stamp`);
  }
  console.log(`To stamp: ${plan.stamp.length} rows. Left alone (found for more than one team): ${plan.ambiguous.length}.`);
  for (const a of plan.ambiguous) {
    console.log(`  ${collection}/${a.id}: teams ${a.teamIds.join(", ")}; scout "${a.scoutName}" (${a.scoutId || "no id"}), event ${a.eventKey || "?"}, match ${a.matchId || "?"}`);
  }
  if (!o.apply) {
    console.log("Dry run finished: nothing was written.");
    return 0;
  }

  let written = 0;
  let skipped = 0;
  for (const step of plan.stamp) {
    if (written >= o.max) {
      console.log(`Stopped at --max=${o.max}; run again to continue (stamped rows are no longer found).`);
      break;
    }
    const ref = db.collection(collection).doc(step.id);
    const done = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || !isUnstamped(snap.data() ?? {})) return false; // deleted or stamped since the read
      tx.update(ref, { teamId: step.teamId });
      return true;
    });
    if (done) written += 1;
    else skipped += 1;
  }
  console.log(`Done: ${written} rows stamped, ${skipped} skipped (deleted or already stamped since the read).`);
  return 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    console.error(`stamp-legacy-entries: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
);
