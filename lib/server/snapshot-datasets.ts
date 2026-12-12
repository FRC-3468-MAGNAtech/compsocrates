import "server-only";
import type { Firestore } from "firebase-admin/firestore";
import { csUserToMember } from "@/data/cs/users";
import type { CsUserDoc } from "@/data/cs/types";
import { ftcUserToMember, type FtcUserDoc } from "@/data/ftc/users";
import { DEFAULT_PROGRAM, type ProgramId } from "@/config/programs/types";
import { programPath } from "@/lib/firebase/paths";
import { readMembership } from "@/lib/memberships/model";
import { membershipToMember } from "@/lib/memberships/roster-member";
import { readServerRoster } from "@/lib/server/team-roster";
import { getMembershipsEnabled } from "@/lib/server/team-settings";
import { ROSTER_STAMP_FIELD } from "@/lib/roster-stamp";
import type { TeamMember } from "@/lib/team-members";
import { LEGACY_TTL_SECONDS, changeFingerprint, libraryFingerprint, type SnapshotDataset } from "@/lib/snapshot/model";

/**
 * What each snapshot dataset reads and how, per program (read reduction 2a). The ONE place the server maps a program id to its collections, queries and mappers (the
 * same pattern as `lib/server/live-program.ts`); the route, the cache and the browser hooks are shared and never name a program.
 *
 *  - ROSTER (a team's part): the member rows, already mapped to `TeamMember` here so the response carries only what the browser's own reader shows (no raw user
 *    documents: nothing the person's screen does not already use). With the memberships switch ON the active memberships are merged in, through the existing
 *    server roster seam, in the same order the browser merged them.
 *  - LIBRARY (shared parts): the published library matches as raw `{ id, data }` documents, converted by the browser with the same converter it always used. A program
 *    whose library also holds a team's own hand-made matches gets a second, team-keyed part.
 *  - ENTRIES (T-240 (b)): the team's scouting entries as raw documents (`teamId ==`), plus, for a program whose old rows can lack a team (`entries.legacy`), a second part
 *    with those rows, found the way the browser found them, kept 6 hours. FLAGS: the team's flag-state documents, for a program that keeps them apart from the entries.
 */
type Where = [field: string, value: string | boolean];

type ProgramSnapshotSpec = {
  mapMember: (uid: string, data: Record<string, unknown>) => TeamMember | null;
  library: {
    /** Equality filters of the program-wide part (readable by any signed-in user). */
    shared: Where[];
    /** Equality filters of the team's own documents (`teamField == the caller's team`), or null when the program has none. */
    own: { filters: Where[]; teamField: string } | null;
  };
  entries: {
    /** The program's entry collection (read through `programPath`, `teamId ==`). */
    collection: string;
    /** Old rows with an empty `teamId` exist and are found through the roster's `scoutId` / `scoutName` (the browser's `loadLegacyRows`). */
    legacy: boolean;
  };
  /** The program's separate flag-state collection (`teamId ==`), or null when flags live on the entries themselves. */
  flags: string | null;
};

const rootSpec: ProgramSnapshotSpec = {
  mapMember: (uid, data) => csUserToMember(uid, data as CsUserDoc),
  library: { shared: [["published", true]], own: null },
  entries: { collection: "scouting", legacy: true },
  flags: "scoutingFlagStates",
};

const namespacedSpec: ProgramSnapshotSpec = {
  mapMember: (uid, data) => ftcUserToMember(uid, data as FtcUserDoc),
  library: { shared: [["published", true], ["origin", "api"]], own: { filters: [["published", true]], teamField: "teamId" } },
  entries: { collection: "scoutEntries", legacy: false },
  flags: null,
};

export const snapshotSpec = (program: ProgramId): ProgramSnapshotSpec => (program === DEFAULT_PROGRAM ? rootSpec : namespacedSpec);

/** `ttlSeconds` overrides the dataset's TTL for this part (the historical legacy rows). */
export type DatasetPart = { name: string; scope: "team" | "program"; ttlSeconds?: number; build: () => Promise<unknown[]>; fingerprint?: () => Promise<string> };

/** The roster of a team: users first, then memberships of people whose user document points elsewhere (the browser's `mergeMembers` order). */
function rosterPart(db: Firestore, program: ProgramId, teamId: string): DatasetPart {
  const spec = snapshotSpec(program);
  return {
    name: "roster",
    scope: "team",
    build: async () => {
      const rows = await readServerRoster(db, program, teamId);
      const out: TeamMember[] = [];
      for (const row of rows) {
        if (row.source === "user") {
          const member = spec.mapMember(row.uid, row.data);
          if (member) out.push(member);
        } else {
          const membership = readMembership(row.data);
          if (membership) out.push(membershipToMember(membership));
        }
      }
      return out;
    },
    fingerprint: () => rosterChange(db, program, teamId),
  };
}

/** The team's count and newest `rosterChangedAt` in one roster collection (the stamp query needs the composite index `teamId` + `rosterChangedAt` desc). */
async function rosterSide(coll: FirebaseFirestore.CollectionReference, teamId: string, countFilters: Where[]): Promise<unknown[]> {
  let counted: FirebaseFirestore.Query = coll.where("teamId", "==", teamId);
  for (const [field, value] of countFilters) counted = counted.where(field, "==", value);
  const [n, newest] = await Promise.all([counted.count().get(), coll.where("teamId", "==", teamId).orderBy(ROSTER_STAMP_FIELD, "desc").limit(1).get()]);
  const top = newest.docs[0];
  return [n.data().count, top ? top.id : null, top ? top.data()[ROSTER_STAMP_FIELD] : null];
}

/**
 * T-280: whether the team's roster may have changed, for 2 reads (4 with the memberships switch on) instead of its ~20: the team's user documents counted (a join,
 * a leave) and their newest `rosterChangedAt` (an edit), the same for its memberships (the count of ACTIVE ones, the stamp over all of them), and the switch itself.
 * Every user and membership writer stamps (`lib/roster-stamp.guard.test.ts`); a write that does not shows by the 6-hour bucket. Without the two composite indexes
 * (`firestore.indexes.json`) Firestore refuses the stamp query and the part builds in full, as before.
 */
async function rosterChange(db: Firestore, program: ProgramId, teamId: string): Promise<string> {
  const on = await getMembershipsEnabled(db).catch(() => false);
  const [users, memberships] = await Promise.all([
    rosterSide(db.collection(programPath(program, "users")), teamId, []),
    on ? rosterSide(db.collection(programPath(program, "memberships")), teamId, [["status", "active"]]) : Promise.resolve(null),
  ]);
  return changeFingerprint(on, ...users, ...(memberships ?? []));
}

function libraryQuery(db: Firestore, program: ProgramId, filters: Where[], teamFilter?: Where): FirebaseFirestore.Query {
  let q: FirebaseFirestore.Query = db.collection(programPath(program, "libraryMatches"));
  for (const [field, value] of [...filters, ...(teamFilter ? [teamFilter] : [])]) q = q.where(field, "==", value);
  return q;
}

async function libraryDocs(db: Firestore, program: ProgramId, filters: Where[], teamFilter?: Where): Promise<unknown[]> {
  const snap = await libraryQuery(db, program, filters, teamFilter).get();
  return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
}

/**
 * T-278: whether a library part may have changed, for 2 reads instead of its ~500. The part's own query counted (1 read per 1,000 matches: adds, deletes,
 * publish, unpublish) and the newest `updatedAt` in the WHOLE program collection (1 read: an edit anywhere, published or not, counts). Every library writer
 * stamps `updatedAt` (`lib/library/library-stamp.guard.test.ts`). No index to deploy: a single-field order is automatic and the count uses the indexes the
 * part's query already uses.
 */
async function libraryChange(db: Firestore, program: ProgramId, filters: Where[], teamFilter?: Where): Promise<string> {
  const [counted, newest] = await Promise.all([
    libraryQuery(db, program, filters, teamFilter).count().get(),
    db.collection(programPath(program, "libraryMatches")).orderBy("updatedAt", "desc").limit(1).get(),
  ]);
  const top = newest.docs[0];
  return libraryFingerprint(counted.data().count, top ? top.id : null, top ? top.data().updatedAt : null);
}

function libraryParts(db: Firestore, program: ProgramId, teamId: string): DatasetPart[] {
  const spec = snapshotSpec(program).library;
  const parts: DatasetPart[] = [{ name: "library", scope: "program", build: () => libraryDocs(db, program, spec.shared), fingerprint: () => libraryChange(db, program, spec.shared) }];
  if (spec.own) {
    const own = spec.own;
    const team: Where = [own.teamField, teamId];
    parts.push({ name: "library-own", scope: "team", build: () => libraryDocs(db, program, own.filters, team), fingerprint: () => libraryChange(db, program, own.filters, team) });
  }
  return parts;
}

/**
 * The team's practice sessions (read reduction 2b), every kind and status, as raw `{ id, data }` documents: the browser converts them with the same converter its own
 * Firestore read uses (`csSessionToPractice`, or the program port's `snapshotRows`), so what a screen computes from them does not change. The one query is the one the
 * browser makes today (`teamId ==`, never narrowed by event, never `kind`), through `programPath` so each program reads its own collection. Personal practice
 * (`personalPractice`) is a different collection and never enters. The legacy rows (a scout's sessions saved with an empty `teamId`) and the exclusions (flag states) stay
 * the browser's own extra reads until the entries phase.
 */
function sessionsPart(db: Firestore, program: ProgramId, teamId: string): DatasetPart {
  return {
    name: "sessions",
    scope: "team",
    build: async () => {
      const snap = await db.collection(programPath(program, "practiceSessions")).where("teamId", "==", teamId).get();
      return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
    },
  };
}

/** Firestore's `in` takes at most 30 values. */
const IN_LIMIT = 30;

function chunked<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

const teamDocs = async (db: Firestore, program: ProgramId, name: string, teamId: string): Promise<unknown[]> => {
  const snap = await db.collection(programPath(program, name)).where("teamId", "==", teamId).get();
  return snap.docs.map((d) => ({ id: d.id, data: d.data() }));
};

/**
 * The team's old entry rows saved with an empty `teamId` (T-240 (b)): exactly what the browser's `loadLegacyRows` (`lib/scout-entries.ts`) finds, read on the server once
 * per 6 hours for the whole team instead of by every device. The roster is the same seam (users pointing at the team, then memberships while that switch is on); its
 * uids go into `scoutId in` and its names (a user's `displayName`, a membership's name) into `scoutName in`, 30 per query; a row stamped with any team is not kept.
 */
export async function legacyEntryRows(db: Firestore, program: ProgramId, collectionName: string, teamId: string): Promise<unknown[]> {
  const roster = await readServerRoster(db, program, teamId);
  const uids: string[] = [];
  const names = new Set<string>();
  for (const row of roster) {
    uids.push(row.uid);
    if (row.source === "user") {
      const name = typeof row.data.displayName === "string" ? row.data.displayName.trim() : "";
      if (name) names.add(name);
    } else {
      const membership = readMembership(row.data);
      const name = membership ? membershipToMember(membership).name.trim() : "";
      if (name) names.add(name);
    }
  }
  const coll = db.collection(programPath(program, collectionName));
  const snaps = await Promise.all([
    ...chunked(uids, IN_LIMIT).map((ids) => coll.where("scoutId", "in", ids).get()),
    ...chunked([...names], IN_LIMIT).map((list) => coll.where("scoutName", "in", list).get()),
  ]);
  const byId = new Map<string, unknown>();
  for (const snap of snaps) {
    for (const d of snap.docs) {
      const stamped = d.data().teamId;
      // the browser's `str(teamId).trim() === ""`: missing, null or blank is unstamped; any other value names a team
      if ((stamped === undefined || stamped === null ? "" : String(stamped).trim()) === "" && !byId.has(d.id)) byId.set(d.id, { id: d.id, data: d.data() });
    }
  }
  return [...byId.values()];
}

/**
 * T-281: whether the team's flag states may have changed, for 2 reads instead of its ~60: the team's own count (a new or removed state) and the newest `updatedAt`
 * in the WHOLE collection (an edit, any team's: no index to deploy, and flag edits are rare). This app's two flag writers stamp `updatedAt`
 * (`data/cs/flag-stamp.guard.test.ts`); a write that does not (the `main` site before the release, the console, the account-deletion rewrite) shows by the 6-hour bucket.
 */
async function flagsChange(db: Firestore, program: ProgramId, collectionName: string, teamId: string): Promise<string> {
  const coll = db.collection(programPath(program, collectionName));
  const [counted, newest] = await Promise.all([coll.where("teamId", "==", teamId).count().get(), coll.orderBy("updatedAt", "desc").limit(1).get()]);
  const top = newest.docs[0];
  return changeFingerprint(counted.data().count, top ? top.id : null, top ? top.data().updatedAt : null);
}

/** The team's entries: the stamped rows (dataset TTL), then the program's old unstamped rows (6 hours). The browser joins them by id (the two never overlap). */
function entriesParts(db: Firestore, program: ProgramId, teamId: string): DatasetPart[] {
  const spec = snapshotSpec(program).entries;
  const parts: DatasetPart[] = [{ name: "entries", scope: "team", build: () => teamDocs(db, program, spec.collection, teamId) }];
  if (spec.legacy) parts.push({ name: "entries-legacy", scope: "team", ttlSeconds: LEGACY_TTL_SECONDS, build: () => legacyEntryRows(db, program, spec.collection, teamId) });
  return parts;
}

/** The parts of a dataset for an authorized team, in the order their rows are concatenated. Only the implemented datasets have parts; a program with no flag-state collection has no `flags`. */
export function datasetParts(db: Firestore, dataset: SnapshotDataset, program: ProgramId, teamId: string): DatasetPart[] | null {
  if (dataset === "roster") return [rosterPart(db, program, teamId)];
  if (dataset === "library") return libraryParts(db, program, teamId);
  if (dataset === "sessions") return [sessionsPart(db, program, teamId)];
  if (dataset === "entries") return entriesParts(db, program, teamId);
  if (dataset === "flags") {
    const flags = snapshotSpec(program).flags;
    return flags ? [{ name: "flags", scope: "team", build: () => teamDocs(db, program, flags, teamId), fingerprint: () => flagsChange(db, program, flags, teamId) }] : null;
  }
  return null;
}
