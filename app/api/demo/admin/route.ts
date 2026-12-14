import { getAdminAuth } from "@/lib/firebase/admin";
import { demoAdminFlow } from "@/lib/server/demo-sign-in";
import { flowFail } from "@/lib/server/membership-flows";
import { membershipRoute } from "@/lib/server/membership-route";

/**
 * T-393: Account Settings > Demo sign-in. Body `{ program, action: "status" | "end" | "mode-on" | "mode-off" }`, team admins of that program only; demo
 * mode (the home page sparkle) is the platform owner's. `end` stops a running demo at once. See `lib/server/demo-sign-in.ts`.
 */
export const maxDuration = 30;

export async function POST(request: Request) {
  return membershipRoute(request, async (db, actor, body) => {
    const adminAuth = getAdminAuth();
    if (!adminAuth) return flowFail(503, "server_not_configured", "Server isn't configured.");
    return demoAdminFlow(db, adminAuth, actor, body);
  });
}
