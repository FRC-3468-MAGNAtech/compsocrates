import { getAdminAuth } from "@/lib/firebase/admin";
import { demoAdminFlow } from "@/lib/server/demo-sign-in";
import { flowFail } from "@/lib/server/membership-flows";
import { membershipRoute } from "@/lib/server/membership-route";

/**
 * T-393: Account Settings > Demo sign-in. Body `{ program, action: "status" | "approve" | "end", code? }`, team admins of that program only. Approving a code
 * signs the waiting demo computer in as the admin's Demo account (Test Account role) for at most an hour; `end` stops it at once. See `lib/server/demo-sign-in.ts`.
 */
export const maxDuration = 30;

export async function POST(request: Request) {
  return membershipRoute(request, async (db, actor, body) => {
    const adminAuth = getAdminAuth();
    if (!adminAuth) return flowFail(503, "server_not_configured", "Server isn't configured.");
    return demoAdminFlow(db, adminAuth, actor, body);
  });
}
