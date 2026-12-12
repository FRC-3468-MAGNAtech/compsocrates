// T-197: where the sidebar program switch (one pill per program) goes. It keeps the current page in the other program, so the two programs can be
// compared page by page. Pure (no React), so it is unit tested (switch.test.ts).

import { isUnavailableInProgram } from "@/config/programs";
import type { ProgramId } from "@/config/programs/types";

export const PROGRAM_HOME_PATH = "/dashboard";

/**
 * The program pages with an id in their path, and where the switch goes instead (the id belongs to one program: a team number, an event, a
 * Judge Book card or a recap). `null` keeps the path: a person's page is the same account in both programs. A test keeps this list in step
 * with the `[param]` folders under `app/(app)/[program]`.
 */
export const ID_PAGE_FALLBACKS: Readonly<Record<string, string | null>> = {
  "/analytics/teams/[teamNumber]": "/analytics",
  "/events/[eventKey]": PROGRAM_HOME_PATH,
  "/judge-book/[cardId]": "/judge-book",
  "/people/[uid]": null,
  "/recap/[eventKey]": "/recap",
  "/recap/shared/[shareId]": "/recap",
  // T-266: an Admin Panel tab the other program may not have: its overview
  "/admin/[tab]": "/admin",
};

function matchesPattern(pattern: string, path: string): boolean {
  const want = pattern.split("/");
  const have = path.split("/");
  if (have.length < want.length) return false;
  return want.every((segment, i) => (segment.startsWith("[") ? have[i] !== "" : segment === have[i]));
}

/**
 * The URL of the same page in `target`. `rest` is the current path without its program segment and without a query (the query is dropped:
 * its values, such as a game or an event, belong to one program). The Dashboard is the fallback for the home path and for a page `target`
 * does not have.
 */
export function programSwitchHref(target: ProgramId, rest: string): string {
  let path = (rest.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
  for (const [pattern, fallback] of Object.entries(ID_PAGE_FALLBACKS)) {
    if (fallback !== null && matchesPattern(pattern, path)) {
      path = fallback;
      break;
    }
  }
  if (path === "/" || isUnavailableInProgram(target, path)) path = PROGRAM_HOME_PATH;
  return `/${target}${path}`;
}
