/**
 * T-393: demo sign-in for a presentation on a computer that is not the owner's. Pure rules only (no Firebase): the server half is
 * `lib/server/demo-sign-in.ts`, the routes are `app/api/demo/*`.
 *
 * Demo mode (owner, 2026-12-14): the platform owner turns it on in Account Settings > Demo sign-in. While it is on, 5 quick clicks on the sparkle in the home
 * page tagline get a one-time sign-in for the owner's Demo account (Test Account role) that ends `DEMO_SESSION_MS` later. The end time rides in the sign-in
 * token (`demoUntil`), so the Firestore rules and the server refuse the account after it, whatever the browser does. (The earlier typed codes, a code approved
 * on a phone and a code prepared ahead of time, were removed once demo mode replaced them, owner 2026-12-14.)
 */

/** The longest a demo sign-in lasts. */
export const DEMO_SESSION_MS = 60 * 60 * 1000;
/** The custom claim that carries the end time (epoch ms). The Firestore rules read the same name. */
export const DEMO_CLAIM = "demoUntil";
/** Demo mode turns itself off this long after it is turned on. */
export const DEMO_MODE_MS = 36 * 60 * 60 * 1000;
/** A sparkle click joins the running demo when at least this much of it is left; otherwise it starts a fresh hour. */
export const DEMO_JOIN_MIN_MS = 10 * 60 * 1000;

/** Whether a sparkle click joins the running demo (same Demo account, same end time) instead of starting a new one. Joining never signs anyone out. */
export function demoModeJoins(session: { demoUntil: number; endedAt?: number } | null, nowMs: number): boolean {
  return !!session && session.endedAt === undefined && session.demoUntil - nowMs >= DEMO_JOIN_MIN_MS;
}

/** Demo mode is on until `modeUntil` (a number in the future); anything else is off. */
export function demoModeOn(modeUntil: unknown, nowMs: number): modeUntil is number {
  return typeof modeUntil === "number" && modeUntil > nowMs;
}

/** The Demo account of an admin: one per admin, reused for every demo. */
export function demoUidFor(approverUid: string): string {
  return `demo_${approverUid}`.slice(0, 128);
}

/** The end time a token or claim set carries, or null when it is not a demo sign-in. */
export function demoUntilOf(claims: Record<string, unknown> | null | undefined): number | null {
  const value = claims?.[DEMO_CLAIM];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** A demo sign-in whose time is up (a normal sign-in never is). */
export function demoExpired(claims: Record<string, unknown> | null | undefined, nowMs: number): boolean {
  const until = demoUntilOf(claims);
  return until !== null && nowMs >= until;
}

/** "42 min left" (rounded up, so it reads 1 min until the very end). */
export function demoTimeLeft(untilMs: number, nowMs: number): string {
  const minutes = Math.max(0, Math.ceil((untilMs - nowMs) / 60000));
  return minutes === 1 ? "1 min left" : `${minutes} min left`;
}
