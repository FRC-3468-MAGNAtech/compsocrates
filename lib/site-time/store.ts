import { collection, doc, getDocs, increment, limit, query, serverTimestamp, setDoc, where } from "@/lib/firebase/metered";
import type { ProgramId } from "@/config/programs/types";
import { db } from "@/lib/firebase/client";
import { programPath } from "@/lib/firebase/paths";
import { reportFirestoreError } from "@/lib/firestore-errors";
import { daysToSave, recentMonths, SITE_TIME_COLLECTION, siteTimeDocId, siteTimeMonth, toSiteTimeRow, type PendingSiteTime, type SiteTimeRow } from "./model";

/** The most records the Audit Log reads at once (two months of a large team). */
export const SITE_TIME_READ_LIMIT = 2000;

/** Adds the pending time to the person's records: one write per day with something to save (almost always one). */
export async function saveSiteTime(program: ProgramId, teamId: string, uid: string, pending: PendingSiteTime): Promise<void> {
  const path = programPath(program, SITE_TIME_COLLECTION);
  await Promise.all(
    daysToSave(pending).map(([day, d]) =>
      setDoc(
        doc(db, path, siteTimeDocId(teamId, uid, day)),
        { teamId, uid, day, month: siteTimeMonth(teamId, day), activeMs: increment(d.activeMs), pages: increment(d.pages), updatedAt: serverTimestamp() },
        { merge: true }
      )
    )
  );
}

/** The team's records for this month and last (admins only; one read per record). Rejects on a failed read, which is reported: never an empty list. */
export async function readTeamSiteTime(program: ProgramId, teamId: string, nowMs: number = Date.now()): Promise<{ rows: SiteTimeRow[]; capped: boolean }> {
  const path = programPath(program, SITE_TIME_COLLECTION);
  try {
    const snap = await getDocs(query(collection(db, path), where("teamId", "==", teamId), where("month", "in", recentMonths(teamId, nowMs)), limit(SITE_TIME_READ_LIMIT)));
    const rows = snap.docs.map((d) => toSiteTimeRow(d.data())).filter((r): r is SiteTimeRow => r !== null);
    return { rows, capped: snap.size >= SITE_TIME_READ_LIMIT };
  } catch (err) {
    reportFirestoreError("Couldn't load the time on site", err, `${path} where teamId == ours`);
    throw err;
  }
}
