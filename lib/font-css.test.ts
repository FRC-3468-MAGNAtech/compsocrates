import { describe, expect, it } from "vitest";
import { DEFAULT_FONT_ID, FONT_CHOICES, isFontId } from "@/config/fonts";
import { FONT_STORAGE_KEY, applyFont, currentFont, fontCss, fontInitScript } from "./font-css";

// T-006 step 1: the font selector. A device preference applied through `data-font` before first paint; the default stays Geist.

const fakeRoot = () => {
  const attrs: Record<string, string> = {};
  return { attrs, setAttribute: (k: string, v: string) => void (attrs[k] = v), removeAttribute: (k: string) => void delete attrs[k], getAttribute: (k: string) => attrs[k] ?? null };
};
const fakeStorage = (initial: Record<string, string> = {}) => {
  const data = { ...initial };
  return { data, setItem: (k: string, v: string) => void (data[k] = v), removeItem: (k: string) => void delete data[k], getItem: (k: string) => data[k] ?? null };
};

describe("the curated list", () => {
  it("has the default, unique ids, and a usable stack for each", () => {
    expect(FONT_CHOICES.some((f) => f.id === DEFAULT_FONT_ID)).toBe(true);
    expect(DEFAULT_FONT_ID).toBe("geist");
    expect(new Set(FONT_CHOICES.map((f) => f.id)).size).toBe(FONT_CHOICES.length);
    for (const f of FONT_CHOICES) {
      expect(f.label.length).toBeGreaterThan(0);
      expect(f.stack).toMatch(/sans-serif|monospace/); // always ends in a generic family, so text never falls back to a serif by accident
    }
  });
  it("knows its own ids only (an own-property check)", () => {
    expect(isFontId("atkinson")).toBe(true);
    for (const bad of ["toString", "__proto__", "Geist ", "", null, undefined, 1]) expect(isFontId(bad)).toBe(false);
  });
});

describe("fontCss", () => {
  it("has one rule for each non-default font and none for the default", () => {
    const css = fontCss();
    for (const f of FONT_CHOICES) expect(css.includes(`html[data-font="${f.id}"]`)).toBe(f.id !== DEFAULT_FONT_ID);
    expect(css).toContain("--app-font:");
  });
});

describe("the pre-paint script", () => {
  const run = (stored: Record<string, string>, throwing = false) => {
    const root = fakeRoot();
    const localStorage = { getItem: (k: string) => (throwing ? (() => { throw new Error("blocked"); })() : (stored[k] ?? null)) };
    new Function("document", "localStorage", fontInitScript())({ documentElement: root }, localStorage);
    return root.attrs["data-font"];
  };
  it("applies a saved font", () => {
    expect(run({ [FONT_STORAGE_KEY]: "atkinson" })).toBe("atkinson");
    expect(run({ [FONT_STORAGE_KEY]: "mono" })).toBe("mono");
  });
  it("sets nothing for the default, an unknown value, or no value", () => {
    expect(run({ [FONT_STORAGE_KEY]: "geist" })).toBeUndefined();
    expect(run({ [FONT_STORAGE_KEY]: "toString" })).toBeUndefined();
    expect(run({})).toBeUndefined();
  });
  it("never throws when storage is blocked", () => {
    expect(run({}, true)).toBeUndefined();
  });
});

describe("applyFont", () => {
  it("saves a choice on the device and applies it at once", () => {
    const storage = fakeStorage();
    const root = fakeRoot();
    expect(applyFont("classic", storage, root)).toBe("classic");
    expect(storage.data[FONT_STORAGE_KEY]).toBe("classic");
    expect(root.attrs["data-font"]).toBe("classic");
    expect(currentFont(root)).toBe("classic");
  });
  it("the default is stored as no value, and clears the attribute", () => {
    const storage = fakeStorage({ [FONT_STORAGE_KEY]: "mono" });
    const root = fakeRoot();
    root.setAttribute("data-font", "mono");
    expect(applyFont("geist", storage, root)).toBe("geist");
    expect(storage.data[FONT_STORAGE_KEY]).toBeUndefined();
    expect(root.attrs["data-font"]).toBeUndefined();
    expect(currentFont(root)).toBe("geist");
  });
  it("an unknown id is the default; blocked storage still applies it to this page", () => {
    const root = fakeRoot();
    expect(applyFont("nope", fakeStorage(), root)).toBe("geist");
    const blocked = { setItem: () => { throw new Error("blocked"); }, removeItem: () => { throw new Error("blocked"); } };
    expect(applyFont("system", blocked, root)).toBe("system");
    expect(root.attrs["data-font"]).toBe("system");
  });
  it("currentFont ignores a value it does not know", () => {
    const root = fakeRoot();
    root.setAttribute("data-font", "wingdings");
    expect(currentFont(root)).toBe("geist");
  });
});
