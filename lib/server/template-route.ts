import "server-only";
import { NextResponse } from "next/server";
import { isProgramId, type ProgramId } from "@/config/programs/types";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { serverSignInProblem, verifyBearerToken } from "@/lib/server/require-user";
import { handleTemplateAction, TemplateRouteError } from "@/lib/server/templates";

// A form template can be 256 KB; the body adds a little to that.
const MAX_BODY_BYTES = 320 * 1024;

const fail = (status: number, code: string, error: string) => NextResponse.json({ ok: false, code, error }, { status });

/**
 * The HTTP side of form templates for ONE implementation shared by every program (see lib/server/templates.ts for each action).
 *
 * `expected` is the program a route is bound to: a program's own route passes its id and then the body MUST name that program (never a cookie; another KNOWN
 * program is refused, and so is anything else). The root `/api/templates` passes nothing: the body's `program` is optional there (none = the default
 * program, as the older pages send it) and an unknown one is a 400 in the handler.
 */
export async function templateRoute(request: Request, expected?: ProgramId): Promise<NextResponse> {
  const decoded = await verifyBearerToken(request);
  if (!decoded) {
    const problem = serverSignInProblem();
    return problem ? fail(503, "server_not_configured", problem) : fail(401, "not-signed-in", "Not signed in.");
  }
  const db = getAdminFirestore();
  if (!db) return fail(503, "server_not_configured", "Server isn't configured.");

  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return fail(413, "too-large", "That's too large.");
  const raw = await request.text().catch(() => "");
  if (raw.length > MAX_BODY_BYTES) return fail(413, "too-large", "That's too large.");
  let body: Record<string, unknown> | null = null;
  try {
    const parsed = JSON.parse(raw);
    body = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    body = null;
  }
  if (!body) return fail(400, "bad-request", "That request couldn't be read.");

  if (expected) {
    if (typeof body.program !== "string") return fail(400, "invalid_program", "Say which program this is for.");
    if (isProgramId(body.program) && body.program !== expected) return fail(400, "program_not_supported", "This route has no meaning for that program.");
    if (body.program !== expected) return fail(400, "invalid_program", "Unknown program.");
  }

  try {
    return NextResponse.json(await handleTemplateAction(db, decoded, body));
  } catch (err) {
    if (err instanceof TemplateRouteError) return fail(err.status, err.code, err.message);
    console.error("templates route failed:", err instanceof Error ? err.message : err);
    return fail(500, "error", "Something went wrong.");
  }
}
