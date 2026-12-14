import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getAdminAuth } from "@/lib/firebase/admin";
import { SESSION_COOKIE_NAME, SESSION_MAX_AGE_MS } from "@/lib/server/session-cookie";
import { demoUntilOf } from "@/lib/demo/demo-sign-in";

/**
 * Exchanges a fresh Firebase ID token (minted client-side, short-lived) for
 * an HttpOnly session cookie the server can verify on every request —
 * Server Actions have no way to read an Authorization header, so this cookie
 * is what lib/server/require-user.ts checks before serving FIRST API data.
 * lib/auth.tsx calls this every time onAuthStateChanged reports a signed-in
 * user (covers login, signup, first-run setup, and session restore on page
 * load) and calls DELETE on sign-out.
 */
export async function POST(request: Request) {
  const adminAuth = getAdminAuth();
  if (!adminAuth) {
    return NextResponse.json({ error: "Firebase Admin isn't configured on this server." }, { status: 503 });
  }

  const body = await request.json().catch(() => null);
  const idToken = body?.idToken;
  if (typeof idToken !== "string" || !idToken) {
    return NextResponse.json({ error: "Missing idToken." }, { status: 400 });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    // T-393: a demo sign-in's cookie lasts no longer than the demo (at least 5 minutes: Firebase's minimum); an ended demo gets none.
    const demoUntil = demoUntilOf(decoded);
    if (demoUntil !== null && Date.now() >= demoUntil) return NextResponse.json({ error: "The demo has ended." }, { status: 401 });
    const lifetimeMs = demoUntil === null ? SESSION_MAX_AGE_MS : Math.max(5 * 60 * 1000, demoUntil - Date.now());
    const sessionCookie = await adminAuth.createSessionCookie(idToken, { expiresIn: lifetimeMs });
    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE_NAME, sessionCookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(lifetimeMs / 1000),
    });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Invalid or expired ID token." }, { status: 401 });
  }
}

export async function DELETE() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
  return NextResponse.json({ ok: true });
}
