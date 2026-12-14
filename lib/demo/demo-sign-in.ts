/**
 * T-393: demo sign-in for a presentation on a computer that is not the owner's. Pure rules only (no Firebase): the server half is
 * `lib/server/demo-sign-in.ts`, the routes are `app/api/demo/*`.
 *
 * The flow: the demo computer opens `/demo` (or types the Konami code on the login page), which asks the server for a request and shows its short
 * code. A team admin, signed in on their own phone, types that code in Account Settings > Demo sign-in. The demo computer, polling with the secret only
 * it holds, then gets a one-time sign-in for the team's Demo account (Test Account role) that ends `DEMO_SESSION_MS` after the approval. The end time
 * rides in the sign-in token (`demoUntil`), so the Firestore rules and the server refuse the account after it, whatever the browser does.
 */

/** The longest a demo sign-in lasts, from the admin's approval. */
export const DEMO_SESSION_MS = 60 * 60 * 1000;
/** How long a code shown on the demo computer can be approved. */
export const DEMO_REQUEST_MS = 10 * 60 * 1000;
/** How often the demo computer asks whether its code was approved. */
export const DEMO_POLL_MS = 3000;
/** The custom claim that carries the end time (epoch ms). The Firestore rules read the same name. */
export const DEMO_CLAIM = "demoUntil";

/** Letters and digits that cannot be confused when read off a projector (no 0/O, 1/I/L, 5/S, 2/Z, 8/B). */
export const DEMO_CODE_ALPHABET = "ACDEFGHJKMNPQRTUVWXY34679";
export const DEMO_CODE_LENGTH = 6;
/**
 * T-393 follow-up (owner, 2026-12-14: "having to do a verification code would take longer"): a code an admin PREPARES ahead of time, typed once on the demo
 * computer, no phone step. Longer (8 characters: about 150 billion combinations, against rate-limited guesses), one use, and it lasts at most 36 hours.
 */
export const DEMO_PREPARED_CODE_LENGTH = 8;
export const DEMO_PREPARED_MS = 36 * 60 * 60 * 1000;
/** Demo mode (owner, 2026-12-14): the home page sparkle signs in while it is on. It turns itself off after this long. */
export const DEMO_MODE_MS = DEMO_PREPARED_MS;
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

/** A code from random bytes (one byte per character; the small bias of `% 25` does not matter for a 10-minute, one-time code an admin must approve). */
export function demoCodeFromBytes(bytes: ArrayLike<number>, length: number = DEMO_CODE_LENGTH): string {
  if (bytes.length < length) throw new Error("Not enough random bytes.");
  let code = "";
  for (let i = 0; i < length; i++) code += DEMO_CODE_ALPHABET[bytes[i] % DEMO_CODE_ALPHABET.length];
  return code;
}

/** The code as typed (any case, spaces or a dash), or null when it cannot be a code. */
export function normalizeDemoCode(input: unknown, length: number = DEMO_CODE_LENGTH): string | null {
  if (typeof input !== "string") return null;
  const code = input.toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== length) return null;
  for (const ch of code) if (!DEMO_CODE_ALPHABET.includes(ch)) return null;
  return code;
}

/** The code as shown: `ABC-DEF`. */
export function formatDemoCode(code: string): string {
  if (code.length === DEMO_PREPARED_CODE_LENGTH) return `${code.slice(0, 4)}-${code.slice(4)}`;
  return code.length === DEMO_CODE_LENGTH ? `${code.slice(0, 3)}-${code.slice(3)}` : code;
}

/** The Demo account of an approver: one per admin, reused for every demo they approve. */
export function demoUidFor(approverUid: string): string {
  return `demo_${approverUid}`.slice(0, 128);
}

export type DemoRequestStatus = "pending" | "approved" | "claimed" | "prepared" | "cancelled";
export type DemoRequestDoc = { code: string; status: DemoRequestStatus; createdAt: number; expiresAt: number; demoUntil?: number };

/** What the demo computer is told when it asks about its request. */
export type DemoPollState = "pending" | "ready" | "used" | "expired";

export function demoPollState(doc: DemoRequestDoc | null, nowMs: number): DemoPollState {
  if (!doc) return "expired";
  if (doc.status === "claimed") return "used";
  if (doc.status === "prepared" || doc.status === "cancelled") return "expired";
  if (doc.status === "approved") return typeof doc.demoUntil === "number" && nowMs < doc.demoUntil ? "ready" : "expired";
  return nowMs < doc.expiresAt ? "pending" : "expired";
}

/** Can an admin approve this request now? */
export function demoRequestApprovable(doc: DemoRequestDoc | null, nowMs: number): boolean {
  return !!doc && doc.status === "pending" && nowMs < doc.expiresAt;
}

/** Can a prepared code be typed in now? */
export function demoPreparedRedeemable(doc: DemoRequestDoc | null, nowMs: number): boolean {
  return !!doc && doc.status === "prepared" && nowMs < doc.expiresAt;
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

/** The Konami code (keyboard `KeyboardEvent.key` values). */
export const KONAMI_SEQUENCE = ["ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight", "b", "a"] as const;

/** Feeds one key: returns the new progress (keys matched so far) and whether the whole code was just typed. */
export function konamiStep(progress: number, key: string): { progress: number; done: boolean } {
  const k = key.length === 1 ? key.toLowerCase() : key;
  if (k === KONAMI_SEQUENCE[progress]) {
    const next = progress + 1;
    return next === KONAMI_SEQUENCE.length ? { progress: 0, done: true } : { progress: next, done: false };
  }
  // A wrong key restarts, but it may itself start a new try (a third ArrowUp still leaves two in a row).
  return { progress: k === KONAMI_SEQUENCE[0] ? (progress === 2 ? 2 : 1) : 0, done: false };
}
