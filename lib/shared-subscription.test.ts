import { describe, expect, it, vi } from "vitest";
import { sharedSubscription } from "@/lib/shared-subscription";

function harness() {
  const emits = new Map<string, (value: number) => void>();
  const start = vi.fn((key: string, emit: (value: number) => void) => {
    emits.set(key, emit);
    return stop;
  });
  const stop = vi.fn();
  return { store: sharedSubscription<number>(start), start, stop, emit: (key: string, value: number) => emits.get(key)!(value) };
}

describe("sharedSubscription", () => {
  it("starts one source per key for any number of readers and tells each of them", () => {
    const h = harness();
    const a = vi.fn();
    const b = vi.fn();
    h.store.subscribe("t1", a);
    h.store.subscribe("t1", b);
    expect(h.start).toHaveBeenCalledTimes(1);
    h.emit("t1", 5);
    expect(a).toHaveBeenCalledWith(5);
    expect(b).toHaveBeenCalledWith(5);
    expect(h.store.current("t1")).toBe(5);
    expect(h.store.readers("t1")).toBe(2);
  });

  it("gives a late reader the last value at once", () => {
    const h = harness();
    h.store.subscribe("t1", () => {});
    h.emit("t1", 7);
    const late = vi.fn();
    h.store.subscribe("t1", late);
    expect(late).toHaveBeenCalledWith(7);
    expect(h.start).toHaveBeenCalledTimes(1);
  });

  it("does not hand a late reader a value before the source has answered", () => {
    const h = harness();
    h.store.subscribe("t1", () => {});
    const late = vi.fn();
    h.store.subscribe("t1", late);
    expect(late).not.toHaveBeenCalled();
    expect(h.store.current("t1")).toBeUndefined();
  });

  it("stops the source when the last reader leaves, and starts a fresh one after", () => {
    const h = harness();
    const offA = h.store.subscribe("t1", () => {});
    const offB = h.store.subscribe("t1", () => {});
    offA();
    offA(); // a second call is harmless
    expect(h.stop).not.toHaveBeenCalled();
    offB();
    expect(h.stop).toHaveBeenCalledTimes(1);
    expect(h.store.current("t1")).toBeUndefined();
    h.store.subscribe("t1", () => {});
    expect(h.start).toHaveBeenCalledTimes(2);
  });

  it("keeps keys apart", () => {
    const h = harness();
    const a = vi.fn();
    const b = vi.fn();
    h.store.subscribe("t1", a);
    h.store.subscribe("t2", b);
    h.emit("t2", 3);
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledWith(3);
    expect(h.start).toHaveBeenCalledTimes(2);
  });

  it("ignores a value the source sends after it was stopped", () => {
    const h = harness();
    const a = vi.fn();
    const off = h.store.subscribe("t1", a);
    off();
    h.emit("t1", 9);
    expect(a).not.toHaveBeenCalled();
  });
});
