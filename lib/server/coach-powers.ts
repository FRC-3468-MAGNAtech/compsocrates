import "server-only";
import type { DocumentData, Firestore, Transaction } from "firebase-admin/firestore";
import type { ProgramId } from "@/config/programs/types";
import { programPath } from "@/lib/firebase/paths";

// T-221: a server route that grants something by role reads the same per-person switch as the browser and the rules: a Team Mentor whose Team
// Coach powers an admin turned off (`memberOverrides.<uid>.coachPowers == false` in the team's Page Access document) has a Match Scout's powers.
// Apply the answer with `withCoachPowers` (lib/roles.ts). One document read.

export const pageAccessDocPath = (program: ProgramId, teamId: string): string => `${programPath(program, "teams")}/${teamId}/settings/pageAccess`;

/** True unless the team's Page Access document turns this member's Team Coach powers off. A missing document means on. */
export function coachPowersIn(data: DocumentData | undefined, uid: string): boolean {
  const overrides = data?.memberOverrides;
  const mine = overrides && typeof overrides === "object" ? (overrides as Record<string, unknown>)[uid] : undefined;
  return !(mine && typeof mine === "object" && (mine as Record<string, unknown>).coachPowers === false);
}

export async function readCoachPowers(db: Firestore, program: ProgramId, teamId: string, uid: string, txn?: Transaction): Promise<boolean> {
  const ref = db.doc(pageAccessDocPath(program, teamId));
  const snap = txn ? await txn.get(ref) : await ref.get();
  return coachPowersIn(snap.exists ? snap.data() : undefined, uid);
}
