import { describe, expect, it } from "vitest";
import {
  CUSTOM_NAME_MAX,
  CUSTOM_THEME_LIMIT,
  blankCustomTheme,
  customThemeProblems,
  customThemesKey,
  isCustomThemeId,
  newCustomThemeId,
  normalizeHex,
  parseCustomTheme,
  parseCustomThemes,
  readCustomThemeCache,
  writeCustomThemeCache,
  type CustomTheme,
} from "./custom-themes";
import { buildCustomTheme, customThemeContrastProblems, customThemeSaveProblems, customThemesCss, describeContrastFailures } from "./custom-theme-build";
import { pageBackground, tokensFor, hasModes } from "./theme-tokens";
import { getTheme, isThemeId } from "./themes";

const good: CustomTheme = { id: "custom-abcd1234", name: "Sunset", shape: "linear", angle: 90, dark: ["#ff7a18", "#af002d"], light: ["#ffb347", "#ff6f91", "#845ec2"] };

function fakeStorage() {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}

describe("ids and colors", () => {
  it("a custom id is custom- plus 8 lowercase letters or digits, and is never a built-in theme id", () => {
    expect(isCustomThemeId("custom-abcd1234")).toBe(true);
    for (const bad of ["custom-ABCD1234", "custom-abc", "custom-abcd12345", "team", "", null, 5]) expect(isCustomThemeId(bad)).toBe(false);
    expect(isThemeId("custom-abcd1234")).toBe(false);
  });
  it("normalizes #rrggbb only", () => {
    expect(normalizeHex(" #FF00aa ")).toBe("#ff00aa");
    for (const bad of ["#fff", "ff00aa", "#gg00aa", "red", 5, null]) expect(normalizeHex(bad)).toBeNull();
  });
  it("makes fresh ids and skips taken ones", () => {
    const first = newCustomThemeId([], () => 0);
    expect(first).toBe("custom-00000000");
    let n = 0;
    const next = newCustomThemeId([first], () => (n++ < 8 ? 0 : 0.5));
    expect(next).not.toBe(first);
    expect(isCustomThemeId(next)).toBe(true);
  });
});

describe("parsing what is stored", () => {
  it("keeps a good theme, trims and lowercases", () => {
    expect(parseCustomTheme({ ...good, name: "  Sunset  ", dark: ["#FF7A18", "#AF002D"] })).toEqual(good);
  });
  it("drops a theme with a bad id, name, color count or color", () => {
    expect(parseCustomTheme({ ...good, id: "x" })).toBeNull();
    expect(parseCustomTheme({ ...good, name: "" })).toBeNull();
    expect(parseCustomTheme({ ...good, name: "x".repeat(CUSTOM_NAME_MAX + 1) })).toBeNull();
    expect(parseCustomTheme({ ...good, dark: ["#ff7a18"] })).toBeNull();
    expect(parseCustomTheme({ ...good, light: ["#111111", "#222222", "#333333", "#444444", "#555555"] })).toBeNull();
    expect(parseCustomTheme({ ...good, dark: ["#ff7a18", "nope"] })).toBeNull();
    expect(parseCustomTheme(null)).toBeNull();
    expect(parseCustomTheme("text")).toBeNull();
  });
  it("wraps the angle into 0..359 and defaults a missing one; an unknown shape is linear", () => {
    expect(parseCustomTheme({ ...good, angle: 450 })?.angle).toBe(90);
    expect(parseCustomTheme({ ...good, angle: -90 })?.angle).toBe(270);
    expect(parseCustomTheme({ ...good, angle: "x" })?.angle).toBe(135);
    expect(parseCustomTheme({ ...good, shape: "spiral" })?.shape).toBe("linear");
    expect(parseCustomTheme({ ...good, shape: "radial" })?.shape).toBe("radial");
  });
  it("a list drops invalid and repeated entries and keeps at most the limit", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ ...good, id: `custom-aaaaaaa${i}` }));
    expect(parseCustomThemes(many)).toHaveLength(CUSTOM_THEME_LIMIT);
    expect(parseCustomThemes([good, good, { nope: 1 }])).toEqual([good]);
    expect(parseCustomThemes("x")).toEqual([]);
    expect(parseCustomThemes(undefined)).toEqual([]);
  });
});

describe("editor problems", () => {
  it("a good theme has none; a blank name, short name limit, color count and angle each say so", () => {
    expect(customThemeProblems(good)).toEqual([]);
    expect(customThemeProblems({ ...good, name: "  " })).toContain("Give the theme a name.");
    expect(customThemeProblems({ ...good, dark: ["#ffffff"] }).join(" ")).toContain("dark mode needs 2 to 4 colors");
    expect(customThemeProblems({ ...good, light: ["#ffffff", "nope"] }).join(" ")).toContain("light mode color must be a valid color");
    expect(customThemeProblems({ ...good, angle: 400 }).join(" ")).toContain("angle");
    expect(customThemeProblems({ ...good, shape: "radial", angle: 400 })).toEqual([]);
  });
  it("the starting theme is valid and passes the contrast check", () => {
    const blank = blankCustomTheme("custom-zzzzzzzz");
    expect(customThemeProblems(blank)).toEqual([]);
    expect(customThemeContrastProblems(blank)).toEqual([]);
  });
});

describe("building a theme", () => {
  it("has both modes, each from its own colors, with the chosen angle on the page", () => {
    const def = buildCustomTheme(good);
    expect(def.id).toBe(good.id);
    expect(def.name).toBe("Sunset");
    expect(hasModes(def)).toBe(true);
    const dark = tokensFor(def, "dark");
    const light = tokensFor(def, "light");
    expect(dark.colorScheme).toBe("dark");
    expect(light.colorScheme).toBe("light");
    expect(pageBackground(dark)).toMatch(/^linear-gradient\(90deg,/);
    expect(pageBackground(light)).toMatch(/^linear-gradient\(90deg,/);
    expect(dark.pageStops).not.toEqual(light.pageStops);
  });
  it("a radial theme paints a radial page and carries no angle", () => {
    const def = buildCustomTheme({ ...good, shape: "radial" });
    expect(pageBackground(tokensFor(def, "dark"))).toMatch(/^radial-gradient\(/);
    expect(tokensFor(def, "dark").pageAngle).toBeUndefined();
  });
  it("built-in themes keep their 135 degree page (the angle is opt-in)", () => {
    const t = tokensFor(getTheme("ocean"), "dark");
    expect(t.pageAngle).toBeUndefined();
    if (t.pageStops.length > 1) expect(pageBackground(t)).toMatch(/^linear-gradient\(135deg,|^radial-gradient\(/);
  });
  it("the css has one rule per mode, keyed by its id", () => {
    const css = customThemesCss([good]);
    expect(css).toContain('html[data-theme="custom-abcd1234"][data-mode="dark"]{');
    expect(css).toContain('html[data-theme="custom-abcd1234"][data-mode="light"]{');
    expect(css).toContain("--page-bg:linear-gradient(90deg,");
    expect(customThemesCss([])).toBe("");
  });
});

describe("the contrast check at save", () => {
  it("passes for a well-chosen theme", () => {
    expect(customThemeContrastProblems(good)).toEqual([]);
  });
  it("the builders fit even extreme palettes to be readable, so the check is a safety net that agrees", () => {
    for (const stops of [["#ffffff", "#ffffff"], ["#000000", "#000000"], ["#ffff00", "#00ffff"], ["#fefefe", "#010101"], ["#808080", "#808080"]]) {
      expect(customThemeContrastProblems({ ...good, dark: stops, light: stops })).toEqual([]);
    }
  });
  it("describes failing checks in plain words, each mode and rule once", () => {
    const check = (mode: "dark" | "light", rule: string, ok = false) => ({ theme: "t", mode, rule, ratio: 2, min: 4.5, ok, worst: "" });
    const out = describeContrastFailures([
      check("dark", "text on accent buttons (whole gradient, primary, accent)"),
      check("dark", "text on accent buttons (whole gradient, primary, accent)"),
      check("light", "focus ring on every surface"),
      check("light", "body text on glass, page, overlay and solid surfaces", true),
      check("light", "a rule nobody wrote words for"),
    ]);
    expect(out).toEqual(["In dark mode the text on buttons is hard to read.", "In light mode the keyboard focus outline is hard to see.", "In light mode a rule nobody wrote words for."]);
    expect(describeContrastFailures([])).toEqual([]);
  });
  it("save problems: the form first, then the limit, then contrast", () => {
    const five = Array.from({ length: 5 }, (_, i) => ({ ...good, id: `custom-aaaaaaa${i}` }));
    expect(customThemeSaveProblems({ ...good, name: "" }, [])).toEqual(["Give the theme a name."]);
    expect(customThemeSaveProblems(good, five)[0]).toContain("up to 5 custom themes");
    expect(customThemeSaveProblems(five[0], five)).toEqual([]); // editing one of the five is not adding a sixth
    expect(customThemeSaveProblems(good, [])).toEqual([]);
  });
});

describe("this device's copy", () => {
  it("round-trips themes with their css, and an empty list removes it", () => {
    const s = fakeStorage();
    writeCustomThemeCache("alice", [good], "css-text", s);
    expect(s.data.has(customThemesKey("alice"))).toBe(true);
    expect(readCustomThemeCache("alice", s)).toEqual({ themes: [good], css: "css-text" });
    expect(readCustomThemeCache("bob", s)).toEqual({ themes: [], css: "" });
    writeCustomThemeCache("alice", [], "", s);
    expect(s.data.size).toBe(0);
  });
  it("anything unreadable is none", () => {
    const s = fakeStorage();
    s.data.set(customThemesKey("alice"), "{not json");
    expect(readCustomThemeCache("alice", s)).toEqual({ themes: [], css: "" });
    s.data.set(customThemesKey("alice"), JSON.stringify({ themes: [{ id: "bad" }], css: "x" }));
    expect(readCustomThemeCache("alice", s)).toEqual({ themes: [], css: "" });
  });
});
