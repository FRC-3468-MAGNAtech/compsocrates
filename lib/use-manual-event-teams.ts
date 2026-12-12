"use client";

import { useCallback } from "react";
import { useAuth } from "@/lib/auth";
import { useTeamDoc } from "@/lib/team";
import { readManualTeams } from "@/lib/manual-event-teams";

/**
 * T-041: the team numbers an admin entered by hand, per event, read off the team doc's `manualTeamListsByEvent` (the same realtime team doc
 * every page already reads; Firestore shares one listener for it, so this adds no reads). `forEvent(code)` returns clean ascending numbers,
 * a stable empty list when there are none. Shown merged into an event's team list by `withManualTeams()`.
 */
const NONE: number[] = [];

export function useManualEventTeams(): { forEvent: (eventCode: string) => number[]; loaded: boolean } {
  const { profile } = useAuth();
  const { team, loaded } = useTeamDoc(profile?.teamId ?? null);
  const lists = team?.manualTeamListsByEvent;
  // One callback per stored map, so a memo that depends on `forEvent` recomputes only when the lists change.
  const forEvent = useCallback((eventCode: string) => (lists ? readManualTeams(lists, eventCode) : NONE), [lists]);
  return { forEvent, loaded };
}
