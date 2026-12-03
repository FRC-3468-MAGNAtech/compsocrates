import { EVENT_CONFIG, normalizeEventKey } from "@/config/event";
import type { EventInfo } from "@/lib/events/types";

// T-005: the "App Testing" event. An admin can pick it in a form's event select to try the app without touching real data. An entry saved under it is a TEST
// entry: it is recognised by its event key alone (`isTest` is derived on read, never stored, so no new Firestore field and no rules change), it is left out of
// every real aggregate (the shared readers drop it), and it shows only to admins, in that game's Analytics, when "App Testing" is the chosen event.

/** The key test entries are saved under (config/event.ts: never sent to an event API). Same for both programs. */
export const APP_TESTING_EVENT_CODE = EVENT_CONFIG.fallbackEventKey;

export const isAppTestingCode = (code: string | null | undefined): boolean => !!code && normalizeEventKey(code) === APP_TESTING_EVENT_CODE;

/** True for an entry saved under App Testing (or one carrying an explicit `isTest`). */
export const isTestEntry = (entry: { eventCode: string; isTest?: boolean }): boolean => entry.isTest === true || isAppTestingCode(entry.eventCode);

/** The real entries only. */
export function withoutTestEntries<T extends { eventCode: string; isTest?: boolean }>(entries: readonly T[]): T[] {
  return entries.some(isTestEntry) ? entries.filter((e) => !isTestEntry(e)) : (entries as T[]);
}

/** `eventCodes` is an explicit choice that includes App Testing (the only way test entries enter an aggregate). */
export const eventCodesIncludeTest = (eventCodes: readonly string[] | null): boolean => eventCodes !== null && eventCodes.some(isAppTestingCode);

/** The App Testing event as the form selects list it (no dates, no location, never fetched). */
export function appTestingEvent(season: number): EventInfo {
  return { code: APP_TESTING_EVENT_CODE, season, name: "App Testing", dateStart: "", dateEnd: "", city: null, stateProv: null, country: null, venue: null, website: null, timezone: null, status: "in-progress" };
}

/** An event select's choices with App Testing added at the end for an admin (nobody else sees it; a team that already lists it is left alone). */
export function withAppTestingChoice(events: readonly EventInfo[], isAdmin: boolean, season: number = events[0]?.season ?? EVENT_CONFIG.season): EventInfo[] {
  if (!isAdmin || events.some((e) => isAppTestingCode(e.code))) return [...events];
  return [...events, appTestingEvent(season)];
}
