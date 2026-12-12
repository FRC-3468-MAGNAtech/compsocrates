import { NextResponse } from "next/server";
import { getAdminFirestore } from "@/lib/firebase/admin";
import type { AchievementCaller } from "@/lib/server/achievement-config";
import { readOutreachConfig, saveOutreachConfig, type OutreachSaveInput } from "@/lib/server/outreach-config";
import { isPlatformOwnerToken } from "@/lib/server/owner-admin";
import { serverSignInProblem, verifyBearerToken } from "@/lib/server/require-user";

const MAX_BODY_BYTES = 16 * 1024;

const fail = (status: number, code: string, error: string) => NextResponse.json({ ok: false, code, error }, { status });

async function caller(request: Request): Promise<{ ok: true; who: AchievementCaller } | { ok: false; response: NextResponse }> {
  const decoded = await verifyBearerToken(request);
  if (!decoded) {
    const problem = serverSignInProblem();
    return { ok: false, response: problem ? fail(503, "server_not_configured", problem) : fail(401, "not-signed-in", "Not signed in.") };
  }
  return { ok: true, who: { uid: decoded.uid, name: typeof decoded.name === "string" ? decoded.name : null, isPlatformOwner: isPlatformOwnerToken(decoded) } };
}

/** The outreach event windows of the caller's own team (`?program=<id>`). A caller with no team gets none. */
export async function GET(request: Request) {
  const who = await caller(request);
  if (!who.ok) return who.response;
  const db = getAdminFirestore();
  if (!db) return fail(503, "server_not_configured", "Server isn't configured.");
  try {
    const r = await readOutreachConfig(db, who.who, new URL(request.url).searchParams.get("program"));
    return NextResponse.json(r.body, { status: r.status });
  } catch (err) {
    console.error("outreach read failed:", err instanceof Error ? err.message : err);
    return fail(500, "server_error", "Something went wrong.");
  }
}

/** Save the team's outreach event windows. Team admin of the caller's team, or the platform owner. Body: `{ program, expectedVersion, windows }`. */
export async function PUT(request: Request) {
  const who = await caller(request);
  if (!who.ok) return who.response;
  const db = getAdminFirestore();
  if (!db) return fail(503, "server_not_configured", "Server isn't configured.");
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return fail(413, "too-large", "That's too large.");
  const raw = await request.text().catch(() => "");
  if (raw.length > MAX_BODY_BYTES) return fail(413, "too-large", "That's too large.");
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(400, "bad-request", "That request couldn't be read.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "bad-request", "That request couldn't be read.");
  try {
    const r = await saveOutreachConfig(db, who.who, body as OutreachSaveInput);
    return NextResponse.json(r.body, { status: r.status });
  } catch (err) {
    console.error("outreach save failed:", err instanceof Error ? err.message : err);
    return fail(500, "server_error", "Something went wrong.");
  }
}
