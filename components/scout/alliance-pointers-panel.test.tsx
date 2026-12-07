import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AlliancePointersPanel } from "./alliance-pointers-panel";
import { pointerCountKey, pointerOwnerKey } from "@/lib/forms/alliance-pointers";
import type { FormValues } from "@/lib/forms/types";

const KEY = "flowerPollenNectar";
const config = { items: 4, itemLabel: "Flower", label: "Flower scoring pointers" };
const render = (over: { scouted?: "red" | "blue" | null; on?: boolean; values?: FormValues } = {}) =>
  renderToString(
    <AlliancePointersPanel fieldKey={KEY} config={config} pointsPer={2} values={over.values ?? {}} scouted={over.scouted === undefined ? "red" : over.scouted} on={over.on ?? false} onToggle={() => {}} onChange={() => {}}>
      <div data-testid="plain-counter">plain counter</div>
    </AlliancePointersPanel>
  );

describe("AlliancePointersPanel", () => {
  it("shows the ordinary counter and a locked switch that says what unlocks it until the scouted alliance is known", () => {
    const html = render({ scouted: null, on: true });
    expect(html).toContain("plain counter");
    expect(html).toContain("Flower scoring pointers");
    expect(html).toContain("Pick a match and the robot you are scouting to record each flower by its owner.");
    expect(html).toContain("disabled");
    expect(html).not.toContain("Flower 1");
  });

  it("offers the switch with the ordinary counter while the switch is off", () => {
    const html = render({ on: false });
    expect(html).toContain("Flower scoring pointers");
    expect(html).toContain("plain counter");
    expect(html).not.toContain("Flower 1");
  });

  it("replaces the counter with four flowers, each with a counter and a red / blue owner choice, while on", () => {
    const html = render({ on: true });
    expect(html).not.toContain("plain counter");
    for (const n of [1, 2, 3, 4]) {
      expect(html).toContain(`Flower ${n}`);
      expect(html).toContain(`Flower ${n} owner`);
    }
    expect(html).not.toContain("Flower 5");
    expect(html.match(/>Red</g)).toHaveLength(4);
    expect(html.match(/>Blue</g)).toHaveLength(4);
    expect(html).toContain("Choose the owner to count this one.");
  });

  it("gives each flower its own Bottom Nectar toggle when the config names one", () => {
    const html = renderToString(
      <AlliancePointersPanel fieldKey={KEY} config={{ ...config, toggleKey: "flowerBottomNectar" }} pointsPer={2} toggleLabel="Bottom Nectar" togglePoints={5} values={{}} scouted="red" on onToggle={() => {}} onChange={() => {}}>
        <div>plain counter</div>
      </AlliancePointersPanel>
    );
    for (const n of [1, 2, 3, 4]) expect(html).toContain(`Flower ${n}: Bottom Nectar`);
    expect(html.match(/role="switch"/g)?.length).toBeGreaterThanOrEqual(5); // the pointers switch + four toggles
    expect(render({ on: true })).not.toContain("Bottom Nectar");
  });

  it("shows how many flowers the scouted alliance owns when the config names an owned counter, and only then", () => {
    const values: FormValues = { [pointerOwnerKey(KEY, 1)]: "red", [pointerOwnerKey(KEY, 2)]: "blue", [pointerOwnerKey(KEY, 3)]: "red" };
    const html = renderToString(
      <AlliancePointersPanel fieldKey={KEY} config={{ ...config, ownedKey: "flowerOwnedCount" }} pointsPer={2} values={values} scouted="red" on onToggle={() => {}} onChange={() => {}}>
        <div>plain counter</div>
      </AlliancePointersPanel>
    );
    expect(html).toContain("Flowers owned by the Red alliance: 2 of 4");
    expect(render({ on: true, values })).not.toContain("owned by the Red alliance:");
  });

  it("says which flowers count: owned by the scouted alliance, or the opposing alliance", () => {
    const values: FormValues = { [pointerCountKey(KEY, 1)]: 2, [pointerOwnerKey(KEY, 1)]: "red", [pointerCountKey(KEY, 2)]: 3, [pointerOwnerKey(KEY, 2)]: "blue" };
    const html = render({ on: true, scouted: "red", values });
    expect(html).toContain("Counts for the alliance you are scouting.");
    expect(html).toContain("Opposing alliance: no points.");
    expect(html).toContain('aria-pressed="true"');
  });
});
