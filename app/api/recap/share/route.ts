import { randomBytes } from "node:crypto";
import { adminStore } from "@/lib/server/account-deletion/admin-adapters";
import { membershipRoute } from "@/lib/server/membership-route";
import { consumeRateLimit } from "@/lib/server/rate-limit";
import { handleRecapShare } from "@/lib/server/recap-shares";

/**
 * Recap sharing (T-199 option 2): the owner keeps a copy of the recap parts they chose; named teammates, or team members holding the link, read it here.
 * Body `{ program, teamId, action, ... }`; see `lib/server/recap-shares.ts`.
 */
export const maxDuration = 30;
const HOUR_MS = 60 * 60 * 1000;

export async function POST(request: Request) {
  return membershipRoute(request, (db, actor, body) =>
    handleRecapShare(
      {
        store: adminStore(db),
        nowMs: Date.now(),
        newId: () => randomBytes(16).toString("base64url"),
        rateLimit: async (key, limit) => (await consumeRateLimit(db, key, limit, HOUR_MS)).allowed,
      },
      { uid: actor.uid, name: actor.name },
      body,
    ),
  );
}
