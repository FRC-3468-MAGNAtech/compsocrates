import { describe, expect, it } from "vitest";
import { APP_TESTING_EVENT_CODE, appTestingEvent, eventCodesIncludeTest, isAppTestingCode, isTestEntry, withAppTestingChoice, withoutTestEntries } from "@/lib/events/app-testing";
import type { EventInfo } from "@/lib/events/types";

const real: EventInfo = { ...appTestingEvent(2026), code: "2026lake", name: "Bayou Regional" };

describe("App Testing event", () => {
  it("uses the config's fallback key", () => {
    expect(APP_TESTING_EVENT_CODE).toBe("app-testing");
    expect(isAppTestingCode(" App-Testing ")).toBe(true);
    expect(isAppTestingCode("2026lake")).toBe(false);
    expect(isAppTestingCode("")).toBe(false);
    expect(isAppTestingCode(null)).toBe(false);
  });

  it("flags an entry by its event key or an explicit isTest", () => {
    expect(isTestEntry({ eventCode: "app-testing" })).toBe(true);
    expect(isTestEntry({ eventCode: "2026lake", isTest: true })).toBe(true);
    expect(isTestEntry({ eventCode: "2026lake" })).toBe(false);
  });

  it("drops test entries and keeps the same array when there are none", () => {
    const real1 = { id: "a", eventCode: "2026lake" };
    const test1 = { id: "b", eventCode: "app-testing" };
    expect(withoutTestEntries([real1, test1])).toEqual([real1]);
    const clean = [real1];
    expect(withoutTestEntries(clean)).toBe(clean);
  });

  it("includes test entries only when App Testing is chosen explicitly", () => {
    expect(eventCodesIncludeTest(null)).toBe(false);
    expect(eventCodesIncludeTest(["2026lake"])).toBe(false);
    expect(eventCodesIncludeTest(["2026lake", "app-testing"])).toBe(true);
  });

  it("adds the choice for an admin only, once, in the events' season", () => {
    expect(withAppTestingChoice([real], false)).toEqual([real]);
    const forAdmin = withAppTestingChoice([real], true);
    expect(forAdmin.map((e) => e.code)).toEqual(["2026lake", "app-testing"]);
    expect(forAdmin[1]).toMatchObject({ name: "App Testing", season: 2026 });
    expect(withAppTestingChoice(forAdmin, true)).toHaveLength(2);
    expect(withAppTestingChoice([], true, 2027)[0].season).toBe(2027);
  });
});
