import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FieldMap, SeatPicker } from "@/components/scout/field-map";
import { coerceFieldMap, fieldMapOf, readSeat, turnPoint, turnRect, withMapCount, writeSeat } from "@/lib/forms/field-map";
import { defaultFieldValue, isAnswered } from "@/lib/forms/values";
import type { AlliancePointers, FormField } from "@/lib/forms/types";

const text = (html: string) => html.replace(/<!-- -->/g, "");
const noop = () => {};
// a pinwheel of four items, one on each wall (as the audience sees it)
const ITEMS = [
  { x: 1 / 3, y: 0 },
  { x: 1, y: 1 / 3 },
  { x: 2 / 3, y: 1 },
  { x: 0, y: 2 / 3 },
];
const close = (p: { x: number; y: number }, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x);
  expect(p.y).toBeCloseTo(y);
};

describe("field map seats (T-290)", () => {
  it("from the audience nothing turns", () => close(turnPoint(ITEMS[2], "audience"), 2 / 3, 1));

  it("each seat puts its own wall at the bottom", () => {
    close(turnPoint(ITEMS[3], "red"), 2 / 3, 1); // the red wall (left, from the audience)
    close(turnPoint(ITEMS[1], "blue"), 2 / 3, 1); // the blue wall (right)
    close(turnPoint(ITEMS[0], "far"), 2 / 3, 1); // the rear wall
  });

  it("turns a rectangle to the box around its turned corners", () => {
    const r = turnRect({ x: -0.2, y: 0.2, w: 0.2, h: 0.6 }, "red"); // the red alliance area, outside the left wall
    expect(r.x).toBeCloseTo(0.2);
    expect(r.y).toBeCloseTo(1);
    expect(r.w).toBeCloseTo(0.6);
    expect(r.h).toBeCloseTo(0.2);
  });

  it("remembers the seat on the device, falling back to the audience side", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(readSeat(storage)).toBe("audience");
    writeSeat(storage, "blue");
    expect(readSeat(storage)).toBe("blue");
    expect(readSeat(null)).toBe("audience");
  });
});

describe("field map values", () => {
  const field = { id: "f-m", key: "flowerPlaced", type: "fieldMap", label: "Flowers", mapItems: ITEMS } as FormField;

  it("holds one whole count per item", () => {
    expect(defaultFieldValue(field)).toEqual([0, 0, 0, 0]);
    expect(coerceFieldMap(field, [2, -1, 3.4, "x", 9])).toEqual([2, 0, 3, 0]);
    expect(isAnswered(field, [0, 0, 0, 0])).toBe(true);
  });

  it("sets one item's count and leaves the rest", () => {
    expect(withMapCount({ flowerPlaced: [1, 2, 3, 4] }, field, 3, 7).flowerPlaced).toEqual([1, 2, 7, 4]);
    const same = { flowerPlaced: [1] };
    expect(withMapCount(same, field, 9, 1)).toBe(same);
  });

  it("finds the form's map", () => {
    expect(fieldMapOf({ sections: [{ fields: [field] }] })?.key).toBe("flowerPlaced");
    expect(fieldMapOf({ sections: [{ fields: [{ ...field, mapItems: [] }] }] })).toBeNull();
  });
});

describe("FieldMap", () => {
  const config: AlliancePointers = { items: 4, itemLabel: "Flower", label: "Flowers", toggleKey: "bottom", ownedKey: "owned" };

  it("numbers every item on the map and gives each a card with this robot's count", () => {
    const html = text(renderToString(<FieldMap label="Flowers" itemLabel="Flower" items={ITEMS} seat="red" placed={[1, 0, 2, 0]} onPlaced={noop} />));
    for (const n of [1, 2, 3, 4]) expect(html).toContain(`data-testid="field-map-card-${n}"`);
    expect(html).toContain("Seen from: Red alliance side");
    expect(html).toContain("Placed by this robot");
    expect(html).not.toContain("top-most nectar");
  });

  it("gives the end-of-match scout each item's owner (Red, Blue, Nobody), contents and toggle", () => {
    const values = { "__ptr.flowerPollenNectar.owner1": "red", "__ptr.flowerPollenNectar.count1": 3 };
    const html = text(
      renderToString(
        <FieldMap
          label="Flowers"
          itemLabel="Flower"
          items={ITEMS}
          seat="audience"
          placed={[0, 0, 0, 0]}
          onPlaced={noop}
          endState={{ fieldKey: "flowerPollenNectar", config, values, scouted: "red", pointsPer: 2, toggleLabel: "Bottom Nectar", togglePoints: 5, onChange: noop }}
        />
      )
    );
    expect(html).toContain("Flower 1 owner (top-most nectar)");
    expect(html).toContain("Nobody");
    expect(html).toContain("In flower 1 at the end");
    expect(html).toContain("Bottom Nectar");
    expect(html).toContain("Counts for the alliance you are scouting.");
    expect(html).toContain("Nobody owns it: no points.");
  });

  it("offers the four seats", () => {
    const html = text(renderToString(<SeatPicker seat="far" onChange={noop} />));
    expect(html).toContain("Audience side");
    expect(html).toContain("Blue alliance side");
    expect(html).toMatch(/aria-checked="true"[^>]*>Far side/);
  });
});
