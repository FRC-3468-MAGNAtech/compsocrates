import { NextResponse } from "next/server";
import { getAdminFirestore } from "@/lib/firebase/admin";
import type { AchievementCaller, RouteResult } from "@/lib/server/achievement-config";
import { isPlatformOwnerToken } from "@/lib/server/owner-admin";
import { serverSignInProblem, verifyBearerToken } from "@/lib/server/require-user";
import { clearWinner, readShowcaseRecords, saveRecommendations, saveWinner } from "@/lib/server/showcase-records";

const MAX_BODY_BYTES = 4 * 1024;

const fail = (status: number, code: string, error: string) => NextResponse.json({ ok: false, code, error }, { status });

async function caller(request: Request): Promise<{ ok: true; who: AchievementCaller } | { ok: false; response: NextResponse }> {
  const decoded = await verifyBearerToken(request);
  if (!decoded) {
    const problem = serverSignInProblem();
    return { ok: false, response: problem ? fail(503, "server_not_configured", problem) : fail(401, "not-signed-in", "Not signed in.") };
  }
  return { ok: true, who: { uid: decoded.uid, name: typeof decoded.name === "string" ? decoded.name : null, isPlatformOwner: isPlatformOwnerToken(decoded) } };
}

/** Run one handler for a signed-in caller with the Admin Firestore; a server error never leaks its message. */
async function run(request: Request, label: string, handler: (db: NonNullable<ReturnType<typeof getAdminFirestore>>, who: AchievementCaller) => Promise<RouteResult>) {
  const who = await caller(request);
  if (!who.ok) return who.response;
  const db = getAdminFirestore();
  if (!db) return fail(503, "server_not_configured", "Server isn't configured.");
  try {
    const r = await handler(db, who.who);
    return NextResponse.json(r.body, { status: r.status });
  } catch (err) {
    console.error(`${label} failed:`, err instanceof Error ? err.message : err);
    return fail(500, "server_error", "Something went wrong.");
  }
}

async function readBody(request: Request): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return { ok: false, response: fail(413, "too-large", "That's too large.") };
  const raw = await request.text().catch(() => "");
  if (raw.length > MAX_BODY_BYTES) return { ok: false, response: fail(413, "too-large", "That's too large.") };
  try {
    const body: unknown = JSON.parse(raw);
    if (body && typeof body === "object" && !Array.isArray(body)) return { ok: true, body: body as Record<string, unknown> };
  } catch {
    // fall through
  }
  return { ok: false, response: fail(400, "bad-request", "That request couldn't be read.") };
}

/** The season's recommended scouts (a set), the caller's own picks, whether they may recommend, and the recorded winners (`?program=<id>&season=<game id>`). */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return run(request, "showcase records read", (db, who) => readShowcaseRecords(db, who, params.get("program"), params.get("season")));
}

/** Replace the caller's own recommendations for a season. Body: `{ program, seasonId, scoutUids }` (up to 3). */
export async function PUT(request: Request) {
  const parsed = await readBody(request);
  if (!parsed.ok) return parsed.response;
  return run(request, "showcase recommend", (db, who) => saveRecommendations(db, who, parsed.body));
}

/** Record a season's winner (team admin). Body: `{ program, seasonId, uid, score }`. */
export async function POST(request: Request) {
  const parsed = await readBody(request);
  if (!parsed.ok) return parsed.response;
  return run(request, "showcase winner", (db, who) => saveWinner(db, who, parsed.body));
}

/** Clear a season's recorded winner (team admin). Body: `{ program, seasonId }`. */
export async function DELETE(request: Request) {
  const parsed = await readBody(request);
  if (!parsed.ok) return parsed.response;
  return run(request, "showcase winner clear", (db, who) => clearWinner(db, who, parsed.body));
}
