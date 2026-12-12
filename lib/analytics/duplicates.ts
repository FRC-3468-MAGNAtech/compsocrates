/**
 * T-349 / T-351 (owner, 2026-12-12): when the same robot is scouted more than once in one real-event match, the oldest (first) entry is the one
 * used, and every later one is set aside: out of every stat and out of the Analytics tables, as if excluded. Nothing is stored (the stored
 * `excluded` field is untouched); the later entries keep their "Duplicate Entry" flag and are still listed in Admin Panel's entry tools.
 * An entry an admin excluded (or a failed re-scout check) never counts as the oldest, so the next one is used instead. Pure.
 */
import { isRescoutExcluded } from "@/lib/analytics/rescout-flag";
import type { ScoutEntry } from "@/lib/scout-entries";

type DuplicateInput = Pick<ScoutEntry, "id" | "source" | "eventCode" | "matchType" | "matchNumber" | "teamNumber" | "submittedAt" | "excluded"> &
  Partial<Pick<ScoutEntry, "formId" | "autoFlags">>;

const robotKey = (e: DuplicateInput) => `${e.formId ?? ""}|${e.eventCode}|${e.matchType}|${e.matchNumber}|${e.teamNumber}`;

/** Oldest first: the client submit time, then the id (so the choice is the same on every device). */
export function olderFirst(a: Pick<ScoutEntry, "id" | "submittedAt">, b: Pick<ScoutEntry, "id" | "submittedAt">): number {
  return a.submittedAt < b.submittedAt ? -1 : a.submittedAt > b.submittedAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The ids of the real-event entries set aside as later duplicates of the same robot in the same match. */
export function laterDuplicateIds(entries: readonly DuplicateInput[]): Set<string> {
  const byRobot = new Map<string, DuplicateInput[]>();
  for (const e of entries) {
    if (e.source !== "event" || e.excluded || isRescoutExcluded({ autoFlags: e.autoFlags ?? [] })) continue;
    const key = robotKey(e);
    const list = byRobot.get(key);
    if (list) list.push(e);
    else byRobot.set(key, [e]);
  }
  const later = new Set<string>();
  for (const list of byRobot.values()) {
    if (list.length < 2) continue;
    const [, ...rest] = [...list].sort(olderFirst);
    for (const e of rest) later.add(e.id);
  }
  return later;
}

/** The entries without the later duplicates (for code that reads raw entries rather than the Analytics join). */
export function withoutLaterDuplicates<T extends DuplicateInput>(entries: readonly T[]): T[] {
  const later = laterDuplicateIds(entries);
  return later.size === 0 ? [...entries] : entries.filter((e) => !later.has(e.id));
}
