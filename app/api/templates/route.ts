import { templateRoute } from "@/lib/server/template-route";

/**
 * P23: the server side of form templates (see lib/server/templates.ts for each action): request-publish, update-public, unpublish, report, import
 * (returns the template and counts the use), and the platform owner's approve / reject / take-down / set-official / dismiss-reports / seed-official.
 * The body may name a `program` (none = the default program) (each other program has its own route bound to it, the same handler).
 */
export async function POST(request: Request) {
  return templateRoute(request);
}
