import { withEventYear } from "@/lib/events/names";

/**
 * Option list for the Match Library event dropdowns (Imported and Manual). Pure, so the rules are testable without a browser.
 *
 * The shared glass `Select` (Radix) refuses an item whose value is the empty string, so "nothing chosen" travels as `NO_EVENT_VALUE` and the callers map
 * it back to `null` / `""` with `fromEventSelectValue`.
 */
export const NO_EVENT_VALUE = "__none__";

export type EventOption = { value: string; label: string };

type EventLike = { eventCode: string; eventName: string };

export function eventOptionLabel(event: EventLike): string {
  return `${withEventYear(event.eventName, event.eventCode)} (${event.eventCode})`;
}

/**
 * One option per event, in the given order. When `selectedCode` is set but not in the list (an event just imported, or one from another season) it is
 * appended as a bare code, so the trigger never shows a blank label for a value the page is viewing.
 */
export function eventOptions(events: readonly EventLike[], selectedCode: string | null): EventOption[] {
  const options = events.map((e) => ({ value: e.eventCode, label: eventOptionLabel(e) }));
  if (selectedCode && !options.some((o) => o.value === selectedCode)) options.push({ value: selectedCode, label: selectedCode });
  return options;
}

/** The text the trigger shows for the current choice (the shared `SelectValue` needs it passed explicitly). */
export function selectedEventLabel(options: readonly EventOption[], selectedCode: string | null, emptyLabel: string): string {
  if (!selectedCode) return emptyLabel;
  return options.find((o) => o.value === selectedCode)?.label ?? selectedCode;
}

export function toEventSelectValue(code: string | null | undefined): string {
  return code ? code : NO_EVENT_VALUE;
}

export function fromEventSelectValue(value: string): string | null {
  return value === NO_EVENT_VALUE ? null : value;
}
