import { describe, expect, it } from "vitest";
import {
  allianceOfTeam,
  pointerCountKey,
  pointerItems,
  pointerOwnerKey,
  pointerToggleKey,
  pointerOwnedCount,
  pointerToggleCount,
  pointerTotal,
  readPointersPreference,
  withOwnedFloor,
  withoutPointerDetail,
  withPointerDetail,
  withPointerTotal,
  writePointersPreference,
} from "@/lib/forms/alliance-pointers";
import type { FormValues } from "@/lib/forms/types";

const KEY = "flowerPollenNectar";
const detail = (counts: number[], owners: string[]): FormValues => {
  const v: FormValues = {};
  counts.forEach((c, i) => (v[pointerCountKey(KEY, i + 1)] = c));
  owners.forEach((o, i) => (v[pointerOwnerKey(KEY, i + 1)] = o));
  return v;
};

describe("pointerTotal", () => {
  it("counts only the flowers owned by the scouted alliance", () => {
    const v = detail([3, 2, 5, 1], ["red", "blue", "red", "blue"]);
    expect(pointerTotal(v, KEY, 4, "red")).toBe(8);
    expect(pointerTotal(v, KEY, 4, "blue")).toBe(3);
  });

  it("counts nothing for a flower with no owner chosen", () => {
    expect(pointerTotal(detail([4, 4, 0, 0], ["red", "", "", ""]), KEY, 4, "red")).toBe(4);
  });

  it("is zero when the scouted alliance is unknown", () => {
    expect(pointerTotal(detail([4], ["red"]), KEY, 4, null)).toBe(0);
  });

  it("ignores negative, fractional and non-numeric counters", () => {
    const v: FormValues = { [pointerCountKey(KEY, 1)]: -3, [pointerCountKey(KEY, 2)]: 2.9, [pointerCountKey(KEY, 3)]: "x", [pointerOwnerKey(KEY, 1)]: "red", [pointerOwnerKey(KEY, 2)]: "red", [pointerOwnerKey(KEY, 3)]: "red" };
    expect(pointerTotal(v, KEY, 4, "red")).toBe(2);
  });

  it("reads only the configured number of flowers", () => {
    const v = detail([1, 1, 1, 1, 9], ["red", "red", "red", "red", "red"]);
    expect(pointerTotal(v, KEY, 4, "red")).toBe(4);
    expect(pointerItems(v, KEY, 4)).toHaveLength(4);
  });
});

describe("withPointerTotal", () => {
  const field = { key: KEY, alliancePointers: { items: 4, itemLabel: "Flower", label: "Flower scoring pointers" } };

  it("writes the counted total to the counter's own key", () => {
    const v = { ...detail([3, 2, 0, 0], ["red", "blue", "", ""]), [KEY]: 0 };
    expect(withPointerTotal(v, field, "red", true)[KEY]).toBe(3);
  });

  it("returns the same object when the total already matches (no state churn)", () => {
    const v = { ...detail([3], ["red"]), [KEY]: 3 };
    expect(withPointerTotal(v, field, "red", true)).toBe(v);
  });

  it("leaves the plain counter alone while pointers mode is off or the alliance is unknown", () => {
    const v = { ...detail([3], ["red"]), [KEY]: 7 };
    expect(withPointerTotal(v, field, "red", false)).toBe(v);
    expect(withPointerTotal(v, field, null, true)).toBe(v);
  });

  it("follows the scouted alliance when the scout switches robot", () => {
    const v = { ...detail([3, 2, 0, 0], ["red", "blue", "", ""]), [KEY]: 0 };
    expect(withPointerTotal(v, field, "blue", true)[KEY]).toBe(2);
  });
});

describe("a count that follows the flowers' owners (Bottom Nectar and the owned count)", () => {
  const TOGGLE = "flowerBottomNectarCount";
  const OWNED = "flowerOwnedCount";
  const config = { items: 4, itemLabel: "Flower", label: "Flower scoring pointers", toggleKey: TOGGLE, ownedKey: OWNED };
  const field = { key: KEY, alliancePointers: config };
  const withToggles = (owners: string[], toggles: boolean[]): FormValues => {
    const v: FormValues = { [KEY]: 0, [TOGGLE]: 0, [OWNED]: 0, ...detail([0, 0, 0, 0], owners) };
    toggles.forEach((t, i) => (v[pointerToggleKey(KEY, i + 1)] = t));
    return v;
  };

  it("counts each owned flower that has Bottom Nectar on (5 points each, so two flowers are two)", () => {
    const v = withToggles(["red", "red", "blue", ""], [true, true, true, false]);
    expect(pointerToggleCount(v, KEY, 4, "red")).toBe(2);
    expect(withPointerTotal(v, field, "red", true)[TOGGLE]).toBe(2);
    expect(withPointerTotal(v, field, "blue", true)[TOGGLE]).toBe(1);
  });

  it("counts nothing for a flower owned by the opposing alliance or by nobody", () => {
    const v = withToggles(["blue", "", "red", "red"], [true, true, false, false]);
    expect(pointerToggleCount(v, KEY, 4, "red")).toBe(0);
    expect(withPointerTotal({ ...v, [TOGGLE]: 3 }, field, "red", true)[TOGGLE]).toBe(0);
  });

  it("writes the number of flowers the scouted alliance owns to the owned counter", () => {
    const v = withToggles(["red", "blue", "red", ""], [false, false, false, false]);
    expect(pointerOwnedCount(v, KEY, 4, "red")).toBe(2);
    expect(withPointerTotal(v, field, "red", true)[OWNED]).toBe(2);
    expect(withPointerTotal(v, field, "blue", true)[OWNED]).toBe(1);
  });

  it("follows the scouted alliance when the scout switches robot", () => {
    const v = withToggles(["red", "blue", "", ""], [false, true, false, false]);
    expect(withPointerTotal(v, field, "red", true)[TOGGLE]).toBe(0);
    expect(withPointerTotal(v, field, "blue", true)[TOGGLE]).toBe(1);
  });

  it("leaves the plain counters alone while pointers mode is off or the alliance is unknown, except to keep them consistent", () => {
    const v = { ...withToggles(["red", "", "", ""], [false, false, false, false]), [TOGGLE]: 2, [OWNED]: 3 };
    expect(withPointerTotal(v, field, "red", false)).toBe(v);
    expect(withPointerTotal(v, field, null, true)).toBe(v);
  });

  it("raises the owned count to the Bottom Nectar count a scout typed first, and caps both at the number of flowers", () => {
    expect(withPointerTotal({ [KEY]: 0, [TOGGLE]: 2, [OWNED]: 0 }, field, null, false)).toEqual({ [KEY]: 0, [TOGGLE]: 2, [OWNED]: 2 });
    expect(withOwnedFloor({ [TOGGLE]: 9, [OWNED]: 1 }, config)).toEqual({ [TOGGLE]: 4, [OWNED]: 4 });
    expect(withOwnedFloor({ [TOGGLE]: 1, [OWNED]: 3 }, config)).toEqual({ [TOGGLE]: 1, [OWNED]: 3 });
  });

  it("returns the same object when the counters are already consistent", () => {
    const v: FormValues = { [KEY]: 0, [TOGGLE]: 1, [OWNED]: 2 };
    expect(withOwnedFloor(v, config)).toBe(v);
  });

  it("writes nothing for a role that does not record the fields (they stay absent)", () => {
    const v: FormValues = { ...detail([3], ["red"]), [pointerToggleKey(KEY, 1)]: true };
    expect(withPointerTotal(v, field, "red", true)).toBe(v);
    expect(withOwnedFloor(v, config)).toBe(v);
  });

  it("removes the per-flower toggle keys before submit", () => {
    expect(withoutPointerDetail({ [TOGGLE]: 1, [pointerToggleKey(KEY, 1)]: true })).toEqual({ [TOGGLE]: 1 });
  });
});

describe("withPointerDetail (what an entry is submitted with)", () => {
  const detailKeys = { owner: "flowerOwner", count: "flowerPollen", toggle: "flowerBottom" };
  const field = { key: KEY, alliancePointers: { items: 4, itemLabel: "Flower", label: "Flower scoring pointers", detailKeys } };
  const v: FormValues = { [KEY]: 3, ...detail([3, 2, 0, 0], ["red", "blue", "", ""]), [pointerToggleKey(KEY, 1)]: true };

  it("stores each flower's owner (absent when not chosen), pollen count and Bottom Nectar when pointers mode is on", () => {
    const out = withPointerDetail(v, field, "red", true);
    expect(out).toEqual({
      [KEY]: 3,
      flowerOwner1: "red",
      flowerOwner2: "blue",
      flowerPollen1: 3,
      flowerPollen2: 2,
      flowerPollen3: 0,
      flowerPollen4: 0,
      flowerBottom1: true,
      flowerBottom2: false,
      flowerBottom3: false,
      flowerBottom4: false,
    });
    expect(Object.keys(out).some((k) => k.startsWith("__ptr."))).toBe(false);
  });

  it("stores nothing for the flowers when pointers mode is off or the alliance is unknown", () => {
    expect(withPointerDetail(v, field, "red", false)).toEqual({ [KEY]: 3 });
    expect(withPointerDetail(v, field, null, true)).toEqual({ [KEY]: 3 });
  });

  it("stores nothing for a role that does not record the field, nor for a config with no detail keys", () => {
    const other: FormValues = { ...detail([3], ["red"]) };
    expect(withPointerDetail(other, field, "red", true)).toEqual({});
    const plain = { key: KEY, alliancePointers: { items: 4, itemLabel: "Flower", label: "x" } };
    expect(withPointerDetail(v, plain, "red", true)).toEqual({ [KEY]: 3 });
    expect(withPointerDetail(v, null, "red", true)).toEqual({ [KEY]: 3 });
  });
});

describe("withoutPointerDetail", () => {
  it("removes the private per-flower keys and keeps everything else", () => {
    const v = { ...detail([3], ["red"]), [KEY]: 3, autoLeave: true };
    expect(withoutPointerDetail(v)).toEqual({ [KEY]: 3, autoLeave: true });
  });

  it("returns the same object when there is no detail", () => {
    const v = { [KEY]: 3 };
    expect(withoutPointerDetail(v)).toBe(v);
  });
});

describe("allianceOfTeam", () => {
  const match = { redTeams: [1, 2], blueTeams: [3, 4] };
  it("finds the alliance of a team", () => {
    expect(allianceOfTeam(match, 2)).toBe("red");
    expect(allianceOfTeam(match, 3)).toBe("blue");
  });
  it("is null for an unpicked or unlisted team", () => {
    expect(allianceOfTeam(match, null)).toBeNull();
    expect(allianceOfTeam(match, 99)).toBeNull();
  });
});

describe("the pointers preference", () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  };

  it("is off until switched on, and remembers the choice", () => {
    const s = memory();
    expect(readPointersPreference(s)).toBe(false);
    writePointersPreference(s, true);
    expect(readPointersPreference(s)).toBe(true);
    writePointersPreference(s, false);
    expect(readPointersPreference(s)).toBe(false);
  });

  it("is off, without throwing, when storage is missing or blocked", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readPointersPreference(null)).toBe(false);
    expect(readPointersPreference(blocked)).toBe(false);
    expect(() => writePointersPreference(blocked, true)).not.toThrow();
    expect(() => writePointersPreference(null, true)).not.toThrow();
  });
});
