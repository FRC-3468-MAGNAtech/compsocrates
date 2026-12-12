import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TallyList } from "@/components/scout/tally-list";
import { coerceTallyList, defaultFieldValue, isAnswered, normalizeValues, tallyRange, tallyStats } from "@/lib/forms/values";
import { checkForm } from "@/lib/forms/validate";
import { defaultField } from "@/lib/forms/edit";
import type { Form, FormField } from "@/lib/forms/types";

// React separates adjacent text nodes with comment markers; strip them so the assertions read the visible text.
const text = (html: string) => html.replace(/<!-- -->/g, "");
const noop = () => {};

describe("tally list values (T-290)", () => {
  it("clamps each tap to the range, rounds it, drops what isn't a number and keeps at most maxCycles", () => {
    expect(coerceTallyList({ min: 0, max: 4 }, [4, 5, -1, 2.6, "3", "x", null])).toEqual([4, 4, 0, 3, 3]);
    expect(coerceTallyList({ min: 1, max: 4, maxCycles: 2 }, [0, 4, 4])).toEqual([1, 4]);
    expect(coerceTallyList({}, "not a list")).toEqual([]);
  });

  it("falls back to 0 to 4 when the range is missing or broken", () => {
    expect(tallyRange({})).toEqual({ min: 0, max: 4 });
    expect(tallyRange({ min: 2, max: 1 })).toEqual({ min: 2, max: 4 });
  });

  it("counts taps and adds them up", () => {
    expect(tallyStats([4, 3, 4])).toEqual({ count: 3, total: 11 });
    expect(tallyStats([])).toEqual({ count: 0, total: 0 });
  });

  it("starts empty, and no taps is still an answer", () => {
    const f = { id: "f-v", key: "volleys", type: "tallyList", label: "Volleys" } as FormField;
    expect(defaultFieldValue(f)).toEqual([]);
    expect(isAnswered(f, [])).toBe(true);
  });

  it("normalizes stored values and validates a new tally list field", () => {
    const base: Form = { id: "t", name: "T", formType: "match-scout", version: 1, status: "draft", scoringEnabled: false, sections: [{ id: "s", title: "Teleop", phase: "teleop", visible: true, fields: [] }] } as unknown as Form;
    const field = defaultField(base, "tallyList", "Volleys");
    expect(field).toMatchObject({ type: "tallyList", min: 0, max: 4, maxCycles: 100, itemLabel: "Tap" });
    const form = { ...base, sections: [{ ...base.sections[0], fields: [field] }] };
    expect(normalizeValues(form, { [field.key]: [4, 9] })[field.key]).toEqual([4, 4]);
    const broken = { ...form, sections: [{ ...form.sections[0], fields: [{ ...field, min: 4, max: 4 }] }] };
    expect(checkForm(broken).some((i) => i.code === "tally-range")).toBe(true);
    const scored = { ...form, sections: [{ ...form.sections[0], fields: [{ ...field, scoring: { mode: "perTally" as const, value: 1 } }] }] };
    expect(checkForm(scored).some((i) => i.code === "scoring-mode")).toBe(true);
  });
});

describe("TallyList", () => {
  it("an empty list is a big add button, a disabled undo and a zero", () => {
    const html = text(renderToString(<TallyList label="Teleop volleys" itemLabel="Volley" value={[]} onChange={noop} />));
    expect(html).toContain('aria-label="Add a volley to Teleop volleys, counted as 4"');
    expect(html).toContain("h-14"); // a 56px target
    expect(html).toContain("0 volleys");
    expect(html).not.toContain("how many?");
  });

  it("shows the newest tap's number buttons from min to max, every tap as a 44px chip, and the totals", () => {
    const html = text(renderToString(<TallyList label="Garden pushes" itemLabel="Push" min={1} max={4} value={[4, 2]} onChange={noop} />));
    expect(html).toContain("Push 2: how many?");
    expect(html).toContain('role="radio" aria-checked="true"');
    expect(html).not.toMatch(/role="radio"[^>]*>0</); // the range starts at 1
    expect(html).toContain('aria-label="Push 1: 4. Select to change"');
    expect(html).toContain("h-11 min-w-11");
    expect(html).toContain("2 pushes");
    expect(html).toContain(">6<");
  });

  it("at the limit, add is disabled and says why", () => {
    const html = text(renderToString(<TallyList label="T" value={[4, 4]} maxCycles={2} onChange={noop} />));
    expect(html).toContain("Limit reached");
  });
});
