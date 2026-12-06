import { judgeBookWrite } from "@/lib/server/judge-book-flows";
import { membershipRoute } from "@/lib/server/membership-route";

/**
 * A Judge Book editor who is not a team admin saves a card or the award questions. Body: `{ program, teamId, action: "create" | "update" | "delete" | "guidelines", ... }`
 * (program REQUIRED). The caller's standing on the team is decided on the server; see `lib/server/judge-book-flows.ts`.
 */
export const maxDuration = 30;

export async function POST(request: Request) {
  return membershipRoute(request, (db, actor, body) => judgeBookWrite(db, actor, body));
}
