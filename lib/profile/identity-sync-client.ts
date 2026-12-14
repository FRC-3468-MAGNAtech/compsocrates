"use client";

import { authedApi } from "@/lib/api-client";

/**
 * T-236: ask the server to put the person's one name on every program's user document (and the sign-in email on the other program's). `name`: the name the person just
 * chose on an Account page; leave it out after a profile save. The person's own save has already succeeded, so a failed sync is logged and retried at the next sign-in.
 */
export function requestIdentitySync(name?: string, preferredName?: string): Promise<void> {
  // T-324: `preferredName` (when given, "" clears it) goes on every program's user document too.
  return authedApi("/api/user/identity-sync", { method: "POST", body: { ...(name ? { name } : {}), ...(preferredName !== undefined ? { preferredName } : {}) }, timeoutMs: 15_000 }).then(
    () => undefined,
    (err: unknown) => console.error("couldn't sync your name to the other program:", err instanceof Error ? err.message : err)
  );
}
