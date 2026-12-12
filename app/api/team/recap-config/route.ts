import { membershipRoute } from "@/lib/server/membership-route";
import { recapConfigFlow } from "@/lib/server/recap-config";

/**
 * The team's manual awards and recap dates (T-113). Body: `{ program, action: "read" }` for any member of the caller's own team, or
 * `{ program, action: "save", expectedVersion, awards, recapDates }` for a Judge Book editor (program REQUIRED). The team is the caller's own active team, decided on the server;
 * see `lib/server/recap-config.ts`.
 */
export const maxDuration = 30;

export async function POST(request: Request) {
  return membershipRoute(request, (db, actor, body) => recapConfigFlow(db, actor, body));
}
