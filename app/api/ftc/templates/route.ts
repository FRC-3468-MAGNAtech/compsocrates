import { templateRoute } from "@/lib/server/template-route";

/**
 * Form templates, server side, for an FTC account: the one shared handler (lib/server/templates.ts) bound to the FTC program, so it reads and writes
 * `programs/ftc/...` only. The body names the program (`program: "ftc"`) and the caller's own team (`teamId`, checked against their FTC user document).
 */
export const maxDuration = 30;

export async function POST(request: Request) {
  return templateRoute(request, "ftc");
}
