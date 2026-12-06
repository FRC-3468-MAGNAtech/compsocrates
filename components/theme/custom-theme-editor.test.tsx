import { renderToString as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { blankCustomTheme, type CustomTheme } from "@/lib/custom-themes";
import { CustomThemeEditor } from "./custom-theme-editor";

const html = (el: React.ReactElement) => render(el).replace(/<!-- -->/g, "");
const noop = async () => {};

const saved: CustomTheme = { id: "custom-abcd1234", name: "Sunset", shape: "linear", angle: 90, dark: ["#ff7a18", "#af002d", "#301e67"], light: ["#ffb347", "#845ec2"] };
const disabledSave = /<button[^>]*disabled=""[^>]*data-testid="custom-save"|<button[^>]*data-testid="custom-save"[^>]*disabled=""/;

describe("CustomThemeEditor (T-006 step 3)", () => {
  it("a new theme starts from the blank one: its name, two colors, add-a-color, a preview of both modes, Save on and no Delete", () => {
    const out = html(<CustomThemeEditor initial={blankCustomTheme("custom-zzzzzzzz")} existing={[]} onSave={noop} onCancel={() => {}} />);
    expect(out).toContain('data-testid="custom-theme-editor"');
    expect(out).toContain('value="My theme"');
    expect(out).toContain('data-testid="custom-stop-0"');
    expect(out).toContain('data-testid="custom-stop-1"');
    expect(out).not.toContain('data-testid="custom-stop-2"');
    expect(out).toContain('data-testid="custom-add-stop"');
    expect(out).not.toContain('data-testid="custom-remove-stop-0"'); // two is the minimum, so nothing can be removed
    expect(out).toContain('data-testid="custom-preview"');
    expect(out.match(/data-testid="theme-card"/g)).toHaveLength(2);
    expect(out).toContain("Save theme");
    expect(out).not.toMatch(disabledSave);
    expect(out).not.toContain('data-testid="custom-delete"');
    expect(out).not.toContain('data-testid="custom-problems"');
  });

  it("a saved theme opens on its dark colors with the angle, offers Save changes and Delete, and can remove a color when it has more than two", () => {
    const out = html(<CustomThemeEditor initial={saved} existing={[saved]} onSave={noop} onDelete={noop} onCancel={() => {}} />);
    expect(out).toContain('value="Sunset"');
    expect(out).toContain('data-testid="custom-stop-2"'); // dark has three
    expect(out).toContain('data-testid="custom-remove-stop-0"');
    expect(out).toContain('data-testid="custom-angle"');
    expect(out).toContain("90&deg;".replace("&deg;", "°"));
    expect(out).toContain("Save changes");
    expect(out).toContain('data-testid="custom-delete"');
    expect(out).not.toContain('data-testid="custom-delete-confirm"'); // asked only after the first click
  });

  it("a radial theme has no angle control", () => {
    const out = html(<CustomThemeEditor initial={{ ...saved, shape: "radial" }} existing={[saved]} onSave={noop} onCancel={() => {}} />);
    expect(out).not.toContain('data-testid="custom-angle"');
  });

  it("four colors is the most: no add button", () => {
    const four = { ...saved, dark: ["#ff7a18", "#af002d", "#301e67", "#0b8a6a"] };
    expect(html(<CustomThemeEditor initial={four} existing={[four]} onSave={noop} onCancel={() => {}} />)).not.toContain('data-testid="custom-add-stop"');
  });

  it("a blank name is explained and turns Save off", () => {
    const out = html(<CustomThemeEditor initial={{ ...saved, name: "  " }} existing={[saved]} onSave={noop} onCancel={() => {}} />);
    expect(out).toContain("Give the theme a name.");
    expect(out).toMatch(disabledSave);
  });

  it("at the limit, a new theme says why it cannot be saved", () => {
    const five = Array.from({ length: 5 }, (_, i) => ({ ...saved, id: `custom-aaaaaaa${i}` }));
    const out = html(<CustomThemeEditor initial={blankCustomTheme("custom-zzzzzzzz")} existing={five} onSave={noop} onCancel={() => {}} />);
    expect(out).toContain("up to 5 custom themes");
    expect(out).toMatch(disabledSave);
  });
});
