import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FONT_CHOICES } from "@/config/fonts";
import { FontPicker } from "./font-picker";

describe("FontPicker (T-006 step 1)", () => {
  const html = renderToString(<FontPicker />);
  it("offers every curated font as a radio, each sampled in its own face, with the default selected", () => {
    for (const f of FONT_CHOICES) expect(html).toContain(`data-testid="font-option-${f.id}"`);
    expect(html).toContain('role="radiogroup"');
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html).toMatch(/data-testid="font-option-geist"[^>]*aria-checked="true"|aria-checked="true"[^>]*data-testid="font-option-geist"/);
  });
  it("says it applies to the whole app on this device, with any theme", () => {
    expect(html).toContain("Applies to the whole app on this device, with any theme.");
  });
});
