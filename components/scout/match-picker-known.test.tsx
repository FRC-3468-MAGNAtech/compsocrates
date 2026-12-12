import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProgramProvider } from "@/lib/program/context";
import type { ScheduleSlot } from "@/lib/scheduler/types";

const query = vi.hoisted(() => ({ current: { status: "error", data: null, error: new Error("offline") } as { status: string; data: unknown; error: Error | null } }));
vi.mock("@/lib/events/use-event-query", () => ({ useEventQuery: () => query.current }));
vi.mock("@/lib/events/actions", () => ({ getMatchesForEvent: vi.fn() }));

import { MatchList } from "@/components/scout/match-picker-dialog";
import { assignedEventMatch } from "@/lib/scheduler/known-matches";

// T-340: a two-robot match assigned by hand
const manual: ScheduleSlot[] = [
  { matchType: "Qualification", matchNumber: 12, slot: "red1", teamNumber: 100, scoutUid: "u1" },
  { matchType: "Qualification", matchNumber: 12, slot: "red2", teamNumber: 200, scoutUid: "u2" },
  { matchType: "Qualification", matchNumber: 12, slot: "blue1", teamNumber: 300, scoutUid: "u3" },
  { matchType: "Qualification", matchNumber: 12, slot: "blue2", teamNumber: 400, scoutUid: "u4" },
];

const render = (knownSlots?: ScheduleSlot[]) =>
  renderToStaticMarkup(
    <ProgramProvider program="ftc">
      <MatchList eventCode="EV" season={2026} type="Qualification" onSelect={() => {}} knownSlots={knownSlots} />
    </ProgramProvider>,
  );

describe("Match picker list with matches assigned by hand (T-340)", () => {
  beforeEach(() => {
    query.current = { status: "error", data: null, error: new Error("offline") };
  });

  it("shows the assigned matches and their teams when the schedule cannot be loaded", () => {
    const html = render(manual);
    expect(html).toContain("assigned-matches-note");
    expect(html).toContain("Couldn&#x27;t load the schedule");
    expect(html).toContain("100, 200");
    expect(html).toContain("300, 400");
  });

  it("keeps the old message when nothing is assigned", () => {
    expect(render([])).toContain("Couldn&#x27;t load matches");
    expect(render()).toContain("Couldn&#x27;t load matches");
  });

  it("adds an assigned match the loaded schedule lacks", () => {
    query.current = { status: "success", data: [{ ...assignedEventMatch("Qualification", 11, { red: [1, 2], blue: [3, 4] }), id: "Q11" }], error: null };
    const html = render(manual);
    expect(html).toContain("1, 2");
    expect(html).toContain("100, 200");
    expect(html.indexOf("1, 2")).toBeLessThan(html.indexOf("100, 200"));
  });
});
