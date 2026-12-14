// T-371: the push notification sent to teammates when a scout asks for a sub-in. Pure; the route is app/api/sub-ins/notify/route.ts.
import type { SubInRequest } from "@/lib/sub-ins/model";

/** A request is pushed only right after it was made (no new stored field marks "already sent", so a late or repeated call is refused by age). */
export const SUB_IN_PUSH_WINDOW_MS = 2 * 60 * 1000;
/** The most requests one call may name (a range request makes one per match). */
export const SUB_IN_PUSH_MAX_IDS = 40;

/** The caller's own open requests on their team, made in the last two minutes: the only ones a push may announce. */
export function pushableRequests(requests: readonly SubInRequest[], callerUid: string, teamId: string, now: number): SubInRequest[] {
  return requests.filter(
    (r) => r.requestedById === callerUid && r.teamId === teamId && r.status === "open" && now - r.requestedAt >= -60_000 && now - r.requestedAt <= SUB_IN_PUSH_WINDOW_MS
  );
}

/** One notification for one call: a single match names the robot, several name the count and the first and last match. */
export function subInPushMessage(requests: readonly SubInRequest[]): { title: string; body: string } | null {
  if (requests.length === 0) return null;
  const who = requests[0].requestedByName || "A teammate";
  if (requests.length === 1) {
    const r = requests[0];
    return { title: "Sub-in needed", body: `${who} needs someone to scout team ${r.teamNumber} in ${r.matchLabel}.` };
  }
  const sorted = [...requests].sort((a, b) => a.requestedAt - b.requestedAt);
  return { title: "Sub-ins needed", body: `${who} needs cover for ${requests.length} matches (${sorted[0].matchLabel} to ${sorted[sorted.length - 1].matchLabel}).` };
}

/** Where tapping the notification goes: the Scout page at that event, ready to take the next match. Program-relative. */
export function subInPushPath(eventKey: string): string {
  return `/scout?event=${encodeURIComponent(eventKey)}&load=next`;
}

/** Every device token of the teammates to tell (everyone on the team but the requester), without duplicates. */
export function teammateTokens(members: readonly { uid: string; fcmTokens?: unknown }[], requesterUid: string): string[] {
  const out = new Set<string>();
  for (const m of members) {
    if (m.uid === requesterUid || !Array.isArray(m.fcmTokens)) continue;
    for (const t of m.fcmTokens) if (typeof t === "string" && t) out.add(t);
  }
  return [...out];
}
