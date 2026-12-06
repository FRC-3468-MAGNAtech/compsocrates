"use client";

import { useMemo, useState } from "react";
import { useActiveEvents } from "@/lib/active-event";
import { canonicalEventKey } from "@/lib/events/event-key";
import { eventLabel, withEventYear } from "@/lib/events/names";
import { useEventNames } from "@/lib/events/use-event-names";
import { assignedEventCodes } from "@/lib/profile/assigned-events";
import { useProgramConfig } from "@/lib/program/context";
import { planRecaps, type PendingRecap, type RecapListItem } from "@/lib/recap/plan";
import { isGuestMember } from "@/lib/scout-stats/guests";
import { useScoutStatsSources } from "@/lib/scout-stats/use-scout-stats";
import { useTeamAssignmentSlots } from "@/lib/scout-status/use-assignments";
import { useTeamAssignmentDocs } from "@/lib/team-assignments/store";

// T-093: the browser side of the Event Recap. It reads nothing of its own: the same team sources the profile and Achievements pages already load
// (entries, practice sessions, the roster, published assignments) and the event names and dates the app already resolves. The recap is computed, never stored.

export type MyRecaps =
  | { status: "loading" }
  | { status: "ready"; /** False for a Guest Scout (the shared guest account has no person to recap) and for an account with no team. */ eligible: boolean; recaps: RecapListItem[]; pending: PendingRecap[] };

export function useMyRecaps(uid: string | null, teamId: string | null): MyRecaps {
  const { event: eventRules } = useProgramConfig();
  const sources = useScoutStatsSources(teamId);
  const { slotsByEvent, loaded: slotsLoaded } = useTeamAssignmentSlots(teamId);
  const { docs: teamDocs, loaded: teamDocsLoaded } = useTeamAssignmentDocs(teamId);
  const { allEvents } = useActiveEvents();
  const [nowMs] = useState(() => Date.now());
  const keyShape = eventRules.keyShape;

  const assigned = useMemo(() => (uid ? assignedEventCodes({ uid, slotsByEvent, teamDocs }) : []), [uid, slotsByEvent, teamDocs]);
  const assignedMatchesByKey = useMemo(() => {
    const out = new Map<string, number>();
    if (!uid) return out;
    for (const [code, slots] of slotsByEvent) {
      const matches = new Set(slots.filter((s) => s.scoutUid === uid).map((s) => `${s.matchType}|${s.matchNumber}`));
      if (matches.size > 0) out.set(canonicalEventKey(keyShape, code), matches.size);
    }
    return out;
  }, [uid, slotsByEvent, keyShape]);

  // Every event the person has facts for, named and dated through the shared chain (a bare key is never shown).
  const codes = useMemo(() => {
    const set = new Set<string>();
    for (const e of sources.entries) if (e.uid === uid && e.eventCode) set.add(e.eventCode);
    for (const s of sources.sessions) if (s.uid === uid && s.eventCode) set.add(s.eventCode);
    for (const c of assigned) set.add(c);
    return [...set];
  }, [uid, sources.entries, sources.sessions, assigned]);
  const names = useEventNames(codes);

  const me = sources.members.find((m) => m.uid === uid) ?? null;
  const ready = !!uid && !!teamId && sources.loaded && slotsLoaded && teamDocsLoaded;

  return useMemo<MyRecaps>(() => {
    if (!uid || !teamId) return { status: "ready", eligible: false, recaps: [], pending: [] };
    if (!ready) return { status: "loading" };
    if (me && isGuestMember(me)) return { status: "ready", eligible: false, recaps: [], pending: [] };
    const byKey = new Map<string, { code: string; info: (typeof allEvents)[number] | null }>();
    for (const code of codes) byKey.set(canonicalEventKey(keyShape, code), { code, info: allEvents.find((e) => canonicalEventKey(keyShape, e.code) === canonicalEventKey(keyShape, code)) ?? null });
    const { recaps, pending } = planRecaps({
      uid,
      keyShape,
      entries: sources.entries,
      sessions: sources.sessions,
      assignedEventKeys: assigned,
      assignedMatchesByKey,
      eventInfo: (key) => {
        const row = byKey.get(key);
        const info = row?.info ?? (row ? names[row.code]?.info ?? null : null);
        return info ? { dateStart: info.dateStart, dateEnd: info.dateEnd, timezone: info.timezone, country: info.country, stateProv: info.stateProv } : null;
      },
      eventName: (key) => {
        const row = byKey.get(key);
        const raw = row?.info?.name ?? (row ? names[row.code]?.name : undefined) ?? eventLabel({ key });
        return withEventYear(raw, key);
      },
      now: nowMs,
    });
    return { status: "ready", eligible: true, recaps, pending };
  }, [uid, teamId, ready, me, codes, allEvents, keyShape, sources.entries, sources.sessions, assigned, assignedMatchesByKey, names, nowMs]);
}
