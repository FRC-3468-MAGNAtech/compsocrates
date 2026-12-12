import { describe, expect, it } from "vitest";
import { laterDuplicateIds, withoutLaterDuplicates } from "@/lib/analytics/duplicates";
import { RESCOUT_FLAG_ID } from "@/lib/analytics/rescout-flag";

type E = Parameters<typeof laterDuplicateIds>[0][number];
const e = (id: string, teamNumber: number, submittedAt: string, extra: Partial<E> = {}): E => ({
  id, source: "event", eventCode: "EVT", matchType: "Qualification", matchNumber: 4, teamNumber, submittedAt, excluded: false, formId: "f", autoFlags: [], ...extra,
});

describe("laterDuplicateIds (T-349 / T-351)", () => {
  it("keeps the oldest entry of a robot in a match and sets the later ones aside", () => {
    const list = [e("b", 10, "2026-12-12T10:05:00Z"), e("a", 10, "2026-12-12T10:01:00Z"), e("c", 10, "2026-12-12T10:09:00Z"), e("d", 11, "2026-12-12T10:02:00Z")];
    expect([...laterDuplicateIds(list)].sort()).toEqual(["b", "c"]);
    expect(withoutLaterDuplicates(list).map((x) => x.id)).toEqual(["a", "d"]);
  });

  it("breaks a tie on the submit time by id", () => {
    expect([...laterDuplicateIds([e("y", 10, "T"), e("x", 10, "T")])]).toEqual(["y"]);
  });

  it("uses the next entry when the oldest was excluded by an admin or by a failed re-scout check", () => {
    expect([...laterDuplicateIds([e("a", 10, "1", { excluded: true }), e("b", 10, "2"), e("c", 10, "3")])]).toEqual(["c"]);
    const failed = [{ id: "f1", ruleId: RESCOUT_FLAG_ID, title: "", dismissed: false }] as unknown as E["autoFlags"];
    expect([...laterDuplicateIds([e("a", 10, "1", { autoFlags: failed }), e("b", 10, "2")])]).toEqual([]);
  });

  it("never pairs other matches, events, forms or practice entries", () => {
    const list = [e("a", 10, "1"), e("b", 10, "2", { matchNumber: 5 }), e("c", 10, "3", { eventCode: "OTHER" }), e("d", 10, "4", { formId: "g" }), e("p", 10, "0", { source: "practice" })];
    expect(laterDuplicateIds(list).size).toBe(0);
  });
});
