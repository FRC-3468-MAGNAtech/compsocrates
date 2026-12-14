import { NextResponse } from "next/server";
import { isProgramId } from "@/config/programs/types";
import { firebaseAdminProblem, getAdminFirestore, getAdminMessaging } from "@/lib/firebase/admin";
import { programPath } from "@/lib/firebase/paths";
import { programHref } from "@/lib/program/paths";
import { meterDb } from "@/lib/server/read-meter";
import { checkSession } from "@/lib/server/require-user";
import { parseSubInRequest, SUB_IN_COLLECTION } from "@/lib/sub-ins/model";
import { pushableRequests, subInPushMessage, subInPushPath, SUB_IN_PUSH_MAX_IDS, teammateTokens } from "@/lib/sub-ins/push";

/**
 * T-371: tells the requester's teammates, by push notification, that a sub-in was asked for. The app calls this once right after a request
 * (one call for a whole range). Server-sent, so no browser gains a listener. Only the caller's own open requests made in the last two minutes
 * are announced, and one caller may call at most every 20 seconds per program (in-memory, per instance: a cheap backstop, not a guarantee).
 * Reads: the caller's user doc, the named requests, and the team's user docs (for their device tokens). Writes nothing.
 */
const lastCallByKey = new Map<string, number>();
const MIN_INTERVAL_MS = 20_000;

export async function POST(request: Request) {
  const session = await checkSession();
  if (!session.ok) return NextResponse.json({ ok: false, error: session.message }, { status: session.reason === "not-configured" ? 503 : 401 });
  const body = (await request.json().catch(() => null)) as { program?: unknown; requestIds?: unknown } | null;
  if (!isProgramId(body?.program)) return NextResponse.json({ ok: false, error: "Missing or unknown program." }, { status: 400 });
  const program = body.program;
  const ids = Array.isArray(body.requestIds) ? [...new Set(body.requestIds.filter((x): x is string => typeof x === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(x)))] : [];
  if (ids.length === 0 || ids.length > SUB_IN_PUSH_MAX_IDS) return NextResponse.json({ ok: false, error: "Name between 1 and 40 requests." }, { status: 400 });

  const key = `${program}:${session.uid}`;
  const last = lastCallByKey.get(key);
  if (last && Date.now() - last < MIN_INTERVAL_MS) return NextResponse.json({ ok: true, sent: 0, rateLimited: true });
  lastCallByKey.set(key, Date.now());

  const db = meterDb(getAdminFirestore(), "api/sub-ins/notify");
  if (!db) return NextResponse.json({ ok: false, error: firebaseAdminProblem() ?? "Server isn't configured." }, { status: 503 });
  const messaging = getAdminMessaging();
  if (!messaging) return NextResponse.json({ ok: true, sent: 0, reason: "push-not-configured" });

  try {
    const users = db.collection(programPath(program, "users"));
    const me = await users.doc(session.uid).get();
    const teamId = me.data()?.teamId;
    if (typeof teamId !== "string" || !teamId) return NextResponse.json({ ok: false, error: "No team in this program." }, { status: 403 });

    const refs = ids.map((id) => db.collection(programPath(program, SUB_IN_COLLECTION)).doc(id));
    const snaps = await db.getAll(...refs);
    const requests = pushableRequests(
      snaps.filter((s) => s.exists).map((s) => parseSubInRequest(s.id, s.data() ?? {})),
      session.uid,
      teamId,
      Date.now()
    );
    const message = subInPushMessage(requests);
    if (!message) return NextResponse.json({ ok: true, sent: 0 });

    const members = await users.where("teamId", "==", teamId).get();
    const tokens = teammateTokens(members.docs.map((d) => ({ uid: d.id, fcmTokens: d.data().fcmTokens })), session.uid);
    if (tokens.length === 0) return NextResponse.json({ ok: true, sent: 0 });
    const url = programHref(program, subInPushPath(requests[0].eventKey));
    let sent = 0;
    for (let i = 0; i < tokens.length; i += 500) {
      const result = await messaging.sendEachForMulticast({ tokens: tokens.slice(i, i + 500), notification: message, data: { url, kind: "sub-in" } });
      sent += result.successCount;
    }
    return NextResponse.json({ ok: true, sent });
  } catch (err) {
    console.error("sub-ins/notify failed:", err);
    return NextResponse.json({ ok: false, error: "Internal error." }, { status: 500 });
  }
}
