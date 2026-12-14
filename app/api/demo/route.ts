import { NextResponse } from "next/server";
import { getAdminAuth, getAdminFirestore } from "@/lib/firebase/admin";
import { clientIp } from "@/lib/server/client-ip";
import { pollDemoRequest, redeemDemoMode, redeemPreparedCode, startDemoRequest } from "@/lib/server/demo-sign-in";
import { readJsonBody } from "@/lib/server/route-helpers";

/**
 * T-393: the demo computer's side of the demo sign-in. No sign-in needed. Body `{ action: "request" }` gets a code to show (rate limited by address), and
 * `{ action: "poll", requestId, secret }` asks whether a team admin approved it; the one "ready" answer carries a one-time sign-in token. See
 * `lib/server/demo-sign-in.ts`. `{ action: "redeem", code }` types a code an admin prepared ahead of time; a valid one answers with the token at once.
 * `{ action: "sparkle" }` is the home page sparkle: it signs in only while the owner's demo mode is on.
 */
export const maxDuration = 15;

export async function POST(request: Request) {
  const db = getAdminFirestore();
  const adminAuth = getAdminAuth();
  if (!db || !adminAuth) return NextResponse.json({ ok: false, code: "server_not_configured", error: "Server isn't configured." }, { status: 503 });
  const body = await readJsonBody(request);
  try {
    const result =
      body.action === "request"
        ? await startDemoRequest(db, clientIp(request))
        : body.action === "poll"
          ? await pollDemoRequest(db, adminAuth, body)
          : body.action === "redeem"
            ? await redeemPreparedCode(db, adminAuth, clientIp(request), body)
            : body.action === "sparkle"
              ? await redeemDemoMode(db, adminAuth, clientIp(request))
            : { status: 400, body: { ok: false, code: "invalid_action", error: "Unknown action." } };
    return NextResponse.json(result.body, { status: result.status });
  } catch (err) {
    console.error("demo route failed:", err instanceof Error ? err.message : "unknown error");
    return NextResponse.json({ ok: false, error: "Something went wrong." }, { status: 500 });
  }
}
