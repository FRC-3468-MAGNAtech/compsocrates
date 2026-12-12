/**
 * T-280: the roster change stamp. Every write this app makes to a user document (either program) or a membership document carries `rosterChangedAt` (ms), so the
 * roster snapshot can ask Firestore "has this team's roster changed?" for a few reads (the team's count and its newest stamp) instead of rebuilding it every two
 * minutes. A new document needs no stamp (it changes the count); a write that skips it (the `main` site before the release, the console) shows by the 6-hour
 * safety net. Kept free of Firebase imports: browser and server writers both spread it. Guard: `lib/roster-stamp.guard.test.ts`.
 */
export const ROSTER_STAMP_FIELD = "rosterChangedAt";

/** Whether a document path (`users/u1`, `programs/<program>/memberships/m1`) is a user or membership document: for writers that take paths, not refs. */
export const isRosterDocPath = (path: string): boolean => {
  const parts = path.split("/");
  return parts.length % 2 === 0 && (parts[parts.length - 2] === "users" || parts[parts.length - 2] === "memberships");
};

/** `{ rosterChangedAt: now }`, to spread into a user or membership write. */
export const rosterStamp = (now: number = Date.now()): { rosterChangedAt: number } => ({ rosterChangedAt: now });
