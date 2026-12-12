"use client";

import { onSnapshot } from "@/lib/firebase/metered";
import { useEffect, useState } from "react";
import { normalizeEventKey } from "@/config/event";
import { CS_MATCH_ASSIGNMENTS, csRowsToSlots, isTeamMirrorRow, type CsAssignmentRow } from "@/data/cs/assignments";
import { teamRowsQuery } from "@/lib/assignment-io";
import { isFirebaseConfigured } from "@/lib/firebase/client";
import { reportFirestoreError } from "@/lib/firestore-errors";
import { useProgramConfig } from "@/lib/program/context";
import { useProgramData } from "@/lib/program/data";
import type { ScheduleSlot } from "@/lib/scheduler/types";
import { slotsByEventFromDocs } from "@/lib/scout-status/team-slots";
import { sharedSubscription } from "@/lib/shared-subscription";

/**
 * T-240 (c): the team's `matchAssignments` listener, opened once per tab and team and shared by every `useTeamAssignmentSlots` (the shell, Recap, the profile and
 * achievements each mounted their own). A failed listener answers with no slots, as before.
 */
const teamSlots = sharedSubscription<Map<string, ScheduleSlot[]>>((teamId, emit) =>
  onSnapshot(
    teamRowsQuery(CS_MATCH_ASSIGNMENTS, teamId),
    (snap) => {
      const byEvent = new Map<string, CsAssignmentRow[]>();
      for (const d of snap.docs) {
        const data = d.data();
        if (isTeamMirrorRow(data)) continue;
        const eventKey = normalizeEventKey(String(data.eventKey ?? ""));
        if (!eventKey) continue;
        byEvent.set(eventKey, [...(byEvent.get(eventKey) ?? []), { id: d.id, data }]);
      }
      emit(new Map([...byEvent].map(([eventKey, rows]) => [eventKey, csRowsToSlots(rows)])));
    },
    (err) => {
      reportFirestoreError("matchAssignments (team) subscription failed", err, `${CS_MATCH_ASSIGNMENTS} where teamId == ${teamId}`);
      emit(new Map());
    }
  )
);

/**
 * Every event's published schedule slots for the team, by event code (TBA key) — one team-scoped query of CS's `matchAssignments`
 * (D1) rather than one read per event; Scout Status looks at several events at once. Team-strategy mirror rows are not match
 * slots and are skipped. Robot positions are not derived here (no schedule is fetched for every event): Scout Status counts a
 * scout's matches, it does not read the slot id.
 */
export function useTeamAssignmentSlots(teamId: string | null): { slotsByEvent: Map<string, ScheduleSlot[]>; loaded: boolean } {
  // A program that has not connected assignments has none.
  const { assignments: connected } = useProgramConfig().connection.features;
  // A namespaced program keeps one match doc per team and event: read once through its data port (a few documents, no listener) instead of the root collection below.
  const data = useProgramData();
  const [slotsByEvent, setSlotsByEvent] = useState<Map<string, ScheduleSlot[]>>(new Map());
  const [loaded, setLoaded] = useState(() => !isFirebaseConfigured());

  useEffect(() => {
    if (!data) return;
    if (!connected || !teamId || !isFirebaseConfigured()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSlotsByEvent(new Map());
      setLoaded(true);
      return;
    }
    let cancelled = false;
    data.assignments.getTeam(teamId).then(
      (docs) => {
        if (cancelled) return;
        setSlotsByEvent(slotsByEventFromDocs(docs));
        setLoaded(true);
      },
      () => {
        // already reported by the port
        if (cancelled) return;
        setSlotsByEvent(new Map());
        setLoaded(true);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [data, connected, teamId]);

  useEffect(() => {
    if (data) return;
    if (!connected || !teamId || !isFirebaseConfigured()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSlotsByEvent(new Map());
      setLoaded(true);
      return;
    }
    return teamSlots.subscribe(teamId, (slots) => {
      setSlotsByEvent(slots);
      setLoaded(true);
    });
  }, [data, connected, teamId]);

  return { slotsByEvent, loaded };
}
