import { selfDeleteRoute } from "@/lib/server/account-deletion/wire";

/**
 * The signed-in person asks for their account to be deleted (T-025: a team admin approves; with nobody to approve it starts at once). Body: `{ action?: "request"
 * | "status" | "cancel", confirm: "DELETE" }`; a request needs a recent sign-in (the client re-authenticates first). Answers `requested` or `started`.
 * 404 `deletion_disabled` while `appSettings/global.accountDeletionEnabled` is not true. The answer says only that the deletion started.
 */
export const maxDuration = 30;

export async function POST(request: Request) {
  return selfDeleteRoute(request);
}
