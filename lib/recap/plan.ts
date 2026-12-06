import { canonicalEventKey, seasonOfEventKey, type EventKeyShape } from "@/lib/events/event-key";
import type { PracticeSession } from "@/lib/practice-sessions";
import type { ScoutEntry } from "@/lib/scout-entries";
import { isRecapAvailable, type RecapEvent } from "@/lib/recap/availability";
import { buildRecapFacts } from "@/lib/recap/facts";
import { recapParts, type RecapPart } from "@/lib/recap/model";

// T-093: the events a person has a recap for. Pure: the hook passes what the app already loaded. A recap is NOT stored: this list is "every event
// the person has facts for", split into the ones whose event is over (open now, the archive) and the ones still running (listed, not opened).

export type RecapListItem = { eventKey: string; name: string; parts: RecapPart[]; dateEnd: string | null };
export type PendingRecap = { eventKey: string; name: string };

export type RecapPlanInput = {
  uid: string;
  keyShape: EventKeyShape;
  entries: readonly ScoutEntry[];
  sessions: readonly PracticeSession[];
  /** Every event with a published assignment for the person (any season), as the profile reads them. */
  assignedEventKeys: readonly string[];
  /** Match slots the person was given, by canonical event key. */
  assignedMatchesByKey: ReadonlyMap<string, number>;
  /** What is known of an event (dates and place), or null. An event with no end date never opens on its own. */
  eventInfo: (key: string) => RecapEvent | null;
  eventName: (key: string) => string;
  /** A team's own recap date for an event (a later build), or null. */
  recapDate?: (key: string) => string | null;
  now: Date | number;
};

export function planRecaps(input: RecapPlanInput): { recaps: RecapListItem[]; pending: PendingRecap[] } {
  const { uid, keyShape } = input;
  const canon = (key: string | null | undefined) => canonicalEventKey(keyShape, key ?? "");
  const keys = new Set<string>();
  for (const e of input.entries) if (e.uid === uid && (e.source === "event" || e.source === "live") && !e.excluded && e.eventCode) keys.add(canon(e.eventCode));
  for (const s of input.sessions) if (s.uid === uid && s.eventCode) keys.add(canon(s.eventCode));
  const assigned = [...new Set(input.assignedEventKeys.map(canon))];
  for (const key of assigned) keys.add(key);
  keys.delete("");

  const recaps: RecapListItem[] = [];
  const pending: PendingRecap[] = [];
  for (const eventKey of keys) {
    const season = seasonOfEventKey(keyShape, eventKey);
    const parts = recapParts(
      buildRecapFacts({
        uid,
        eventKey,
        keyShape,
        entries: input.entries,
        sessions: input.sessions,
        // Forms and judging are not read yet (a listener per form type and the Judge Book document: the read-cost note comes first), so those screens are absent for now.
        formEntries: [],
        judgeCards: [],
        assigned: assigned.includes(eventKey),
        assignedMatches: input.assignedMatchesByKey.get(eventKey) ?? 0,
        assignedEventKeysInSeason: assigned.filter((k) => seasonOfEventKey(keyShape, k) === season),
        formLabel: (e) => e.formType,
        awardLabel: (id) => id,
      }),
    );
    if (parts.length === 0) continue;
    const info = input.eventInfo(eventKey);
    const name = input.eventName(eventKey);
    const open = isRecapAvailable({ event: info ?? {}, now: input.now, recapDate: input.recapDate?.(eventKey) ?? null });
    if (open) recaps.push({ eventKey, name, parts, dateEnd: info?.dateEnd ? info.dateEnd.slice(0, 10) : null });
    else pending.push({ eventKey, name });
  }
  recaps.sort((a, b) => (b.dateEnd ?? "").localeCompare(a.dateEnd ?? "") || a.name.localeCompare(b.name));
  pending.sort((a, b) => a.name.localeCompare(b.name));
  return { recaps, pending };
}

/** The recap of one event of the plan, or null (not available yet, or nothing to tell). */
export const findRecap = (recaps: readonly RecapListItem[], eventKey: string, keyShape: EventKeyShape): RecapListItem | null => {
  const want = canonicalEventKey(keyShape, eventKey);
  return recaps.find((r) => r.eventKey === want) ?? null;
};
