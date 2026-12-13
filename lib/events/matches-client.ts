import type { ProgramId } from "@/config/programs/types";
import { getMatchesForEvent as fetchMatchesForEvent } from "@/lib/events/actions";
import { notingPlayoffs } from "@/lib/events/finals-registry";
import type { ActionResult, EventMatch, MatchType } from "@/lib/events/types";

/** `getMatchesForEvent` (the Server Action) for pages: the same call, and a playoff list also records the event's final series for SF / F labels (T-366). */
export async function getMatchesForEvent(eventCode: string, matchType: MatchType, season?: number, program?: ProgramId): Promise<ActionResult<EventMatch[]>> {
  return notingPlayoffs(eventCode, await fetchMatchesForEvent(eventCode, matchType, season, program));
}
