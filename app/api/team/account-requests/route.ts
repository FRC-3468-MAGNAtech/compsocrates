import { teamRequestsRoute } from "@/lib/server/account-deletion/wire";

/**
 * T-025: a verified team admin's account requests. Body `{ program, teamId, action }`: `list` (pending deletion requests of the team: uid and time, no name or
 * email; the screen names people from its own roster), `approve` / `deny` `{ uid }`, `delete-member` `{ uid, confirm: "DELETE" }` (never an admin or the owner; a
 * member who is on another team too is only removed from this one). 404 `deletion_disabled` while `appSettings/global.accountDeletionEnabled` is not true.
 */
export const maxDuration = 30;

export async function POST(request: Request) {
  return teamRequestsRoute(request);
}
