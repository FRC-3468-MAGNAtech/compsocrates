import { describe, expect, it } from "vitest";
import { NO_EVENT_VALUE, eventOptionLabel, eventOptions, fromEventSelectValue, selectedEventLabel, toEventSelectValue } from "@/lib/library/event-options";

const events = [
  { eventCode: "USWABON1", eventName: "Bonney Lake Event" },
  { eventCode: "USWASPO", eventName: "Spokane Event" },
];

describe("event dropdown options", () => {
  it("labels each event with its name and code", () => {
    expect(eventOptionLabel(events[0])).toContain("(USWABON1)");
    expect(eventOptionLabel(events[0])).toContain("Bonney Lake Event");
  });

  it("lists every event in order, value = event code", () => {
    expect(eventOptions(events, null).map((o) => o.value)).toEqual(["USWABON1", "USWASPO"]);
  });

  it("appends the viewed code when it is not in the list", () => {
    const options = eventOptions(events, "OTHER1");
    expect(options.at(-1)).toEqual({ value: "OTHER1", label: "OTHER1" });
    expect(eventOptions(events, "USWASPO")).toHaveLength(2);
  });

  it("returns an empty list for no events and no selection", () => {
    expect(eventOptions([], null)).toEqual([]);
  });

  it("shows the empty label when nothing is chosen and the option label otherwise", () => {
    const options = eventOptions(events, null);
    expect(selectedEventLabel(options, null, "Choose an imported event…")).toBe("Choose an imported event…");
    expect(selectedEventLabel(options, "USWASPO", "x")).toBe(eventOptionLabel(events[1]));
    expect(selectedEventLabel(options, "GONE", "x")).toBe("GONE");
  });

  it("maps 'nothing chosen' to a non-empty sentinel and back (Radix rejects empty item values)", () => {
    expect(toEventSelectValue(null)).toBe(NO_EVENT_VALUE);
    expect(toEventSelectValue("")).toBe(NO_EVENT_VALUE);
    expect(NO_EVENT_VALUE).not.toBe("");
    expect(toEventSelectValue("USWASPO")).toBe("USWASPO");
    expect(fromEventSelectValue(NO_EVENT_VALUE)).toBeNull();
    expect(fromEventSelectValue("USWASPO")).toBe("USWASPO");
  });
});
