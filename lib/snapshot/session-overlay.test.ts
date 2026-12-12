import { beforeEach, describe, expect, it, vi } from "vitest";
import { OVERLAY_MARGIN_MS, OVERLAY_MAX_AGE_MS, applySessionOverlay, noteSessionWrite, pendingSessionTouches, resetSessionOverlayForTests, subscribeSessionWrites, touchKey } from "@/lib/snapshot/session-overlay";

type S = { id: string; teamId: string; status: string };
const s = (id: string, status = "completed", teamId = "T1"): S => ({ id, teamId, status });

beforeEach(() => resetSessionOverlayForTests());

describe("pendingSessionTouches", () => {
  it("lists the writes a snapshot built before them does not cover, oldest first", () => {
    noteSessionWrite("frc", "b", { at: 2_000 });
    noteSessionWrite("frc", "a", { at: 1_000 });
    expect(pendingSessionTouches("frc", 0, 3_000).map((t) => t.id)).toEqual(["a", "b"]);
  });

  it("keeps a write until a snapshot built clearly after it has arrived", () => {
    noteSessionWrite("frc", "a", { at: 10_000 });
    expect(pendingSessionTouches("frc", 10_000 + OVERLAY_MARGIN_MS - 1, 20_000)).toHaveLength(1);
    expect(pendingSessionTouches("frc", 10_000 + OVERLAY_MARGIN_MS, 20_000)).toHaveLength(0);
    // covered notes are forgotten for good
    expect(pendingSessionTouches("frc", 0, 20_000)).toHaveLength(0);
  });

  it("forgets a note after a day", () => {
    noteSessionWrite("frc", "a", { at: 0 });
    expect(pendingSessionTouches("frc", -1, OVERLAY_MAX_AGE_MS + 1)).toHaveLength(0);
  });

  it("keeps programs apart, and the latest write to a document wins", () => {
    noteSessionWrite("frc", "a", { at: 1_000 });
    noteSessionWrite("ftc", "b", { at: 1_000 });
    noteSessionWrite("frc", "a", { at: 5_000, deleted: true });
    expect(pendingSessionTouches("frc", 0, 6_000)).toEqual([{ id: "a", at: 5_000, deleted: true }]);
    expect(pendingSessionTouches("ftc", 0, 6_000).map((t) => t.id)).toEqual(["b"]);
  });

  it("tells subscribers about a write", () => {
    const listener = vi.fn();
    const off = subscribeSessionWrites(listener);
    noteSessionWrite("frc", "a");
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    noteSessionWrite("frc", "b");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("applySessionOverlay", () => {
  const touch = (id: string, at = 1_000, deleted = false) => ({ id, at, deleted });
  const copies = (entries: [string, S | null][], program = "frc", at = 1_000) => new Map(entries.map(([id, v]) => [touchKey(program, touch(id, at)), v] as const));

  it("returns the snapshot untouched when nothing is pending", () => {
    const base = [s("a")];
    expect(applySessionOverlay(base, [], new Map(), "frc", "T1")).toBe(base);
  });

  it("replaces a row with the fresh copy of a document this device wrote (a session finished since the snapshot)", () => {
    const out = applySessionOverlay([s("a", "in-progress"), s("b")], [touch("a")], copies([["a", s("a", "completed")]]), "frc", "T1");
    expect(out).toEqual([s("a", "completed"), s("b")]);
  });

  it("adds a document the snapshot does not hold yet (a session started after it was built)", () => {
    const out = applySessionOverlay([s("a")], [touch("new")], copies([["new", s("new", "in-progress")]]), "frc", "T1");
    expect(out.map((x) => x.id)).toEqual(["a", "new"]);
  });

  it("removes a deleted document, and one that could not be found", () => {
    expect(applySessionOverlay([s("a"), s("b")], [touch("a", 1_000, true)], new Map(), "frc", "T1").map((x) => x.id)).toEqual(["b"]);
    expect(applySessionOverlay([s("a"), s("b")], [touch("b")], copies([["b", null]]), "frc", "T1").map((x) => x.id)).toEqual(["a"]);
  });

  it("leaves a row as it is while its fresh copy has not been read yet", () => {
    const out = applySessionOverlay([s("a", "in-progress")], [touch("a")], new Map(), "frc", "T1");
    expect(out).toEqual([s("a", "in-progress")]);
  });

  it("never adds a copy that belongs to another team, and drops the stale row for it", () => {
    expect(applySessionOverlay([s("a")], [touch("x")], copies([["x", s("x", "completed", "T2")]]), "frc", "T1").map((i) => i.id)).toEqual(["a"]);
    expect(applySessionOverlay([s("a")], [touch("a")], copies([["a", s("a", "completed", "T2")]]), "frc", "T1")).toEqual([]);
  });

  it("does not use a copy read for an earlier write of the same document", () => {
    const out = applySessionOverlay([s("a", "in-progress")], [touch("a", 2_000)], copies([["a", s("a", "completed")]], "frc", 1_000), "frc", "T1");
    expect(out).toEqual([s("a", "in-progress")]);
  });
});
