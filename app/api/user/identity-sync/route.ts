import { membershipRoute } from "@/lib/server/membership-route";
import { identitySyncFlow } from "@/lib/server/identity-sync";

/**
 * T-236: after a person changes their name (either program's Account page) or saves their profile, put the one name on every program's user document and the
 * sign-in email on the other program's. Body: `{ name?: string }` (the name just chosen; leave it out after a profile save). The person is always the caller.
 * See `lib/server/identity-sync.ts`.
 */
export const maxDuration = 30;

export async function POST(request: Request) {
  return membershipRoute(request, (db, actor, body) => identitySyncFlow(db, actor, body));
}
