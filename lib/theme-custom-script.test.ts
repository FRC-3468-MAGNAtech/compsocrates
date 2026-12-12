import { describe, expect, it } from "vitest";
import { themeInitScript } from "@/lib/theme-css";
import { ACCOUNT_APPEARANCE_OWNER_KEY } from "@/lib/account-appearance";
import { COLOR_MODE_STORAGE_KEY, THEME_STORAGE_KEY } from "@/lib/theme-prefs";
import { deviceThemeKey } from "@/lib/theme-scope";
import { CUSTOM_THEME_STYLE_ID, customThemesKey, type CustomTheme } from "@/lib/custom-themes";

// T-006 step 3: the pre-paint script paints a custom theme on the very first frame, from this device's copy of the signed-in account's themes.

const theme: CustomTheme = { id: "custom-abcd1234", name: "Sunset", shape: "linear", angle: 90, dark: ["#ff7a18", "#af002d"], light: ["#ffb347", "#845ec2"] };
const cache = JSON.stringify({ themes: [theme], css: 'html[data-theme="custom-abcd1234"]{--x:1}' });

function run(stored: Record<string, string>, pathname?: string, withDom = true) {
  const attrs: Record<string, string> = {};
  const styles: { id: string; textContent: string }[] = [];
  const documentElement = { setAttribute: (k: string, v: string) => (attrs[k] = v), style: { setProperty: () => {} } };
  const doc: Record<string, unknown> = { documentElement };
  if (withDom) {
    doc.createElement = () => ({ id: "", textContent: "" });
    doc.head = { appendChild: (el: { id: string; textContent: string }) => styles.push(el) };
  }
  const storage = { getItem: (k: string) => stored[k] ?? null };
  const win = { matchMedia: () => ({ matches: false }), ...(pathname === undefined ? {} : { location: { pathname } }) };
  new Function("document", "localStorage", "window", "matchMedia", themeInitScript())(doc, storage, win, win.matchMedia);
  return { attrs, styles };
}

const signedIn = { [ACCOUNT_APPEARANCE_OWNER_KEY]: "alice", [customThemesKey("alice")]: cache };

describe("the pre-paint script and custom themes", () => {
  it("injects the device copy's css and paints the chosen custom theme", () => {
    const { attrs, styles } = run({ ...signedIn, [THEME_STORAGE_KEY]: theme.id, [COLOR_MODE_STORAGE_KEY]: "light" });
    expect(attrs).toMatchObject({ "data-theme": theme.id, "data-mode": "light" });
    expect(styles).toHaveLength(1);
    expect(styles[0].id).toBe(CUSTOM_THEME_STYLE_ID);
    expect(styles[0].textContent).toContain("--x:1");
  });

  it("applies a custom theme chosen as this device's own theme", () => {
    const device = JSON.stringify({ scope: "device", theme: { themeId: theme.id, colorMode: "dark", gradientIntensity: "subtle" } });
    const { attrs } = run({ ...signedIn, [deviceThemeKey("alice")]: device });
    expect(attrs).toMatchObject({ "data-theme": theme.id, "data-mode": "dark" });
  });

  it("falls back to the default when the account has no copy of that theme (another device, deleted, or another account)", () => {
    expect(run({ [ACCOUNT_APPEARANCE_OWNER_KEY]: "alice", [THEME_STORAGE_KEY]: theme.id }).attrs).toMatchObject({ "data-theme": "team" });
    expect(run({ [ACCOUNT_APPEARANCE_OWNER_KEY]: "bob", [customThemesKey("alice")]: cache, [THEME_STORAGE_KEY]: theme.id }).attrs).toMatchObject({ "data-theme": "team" });
  });

  it("with nobody signed in a custom theme never applies", () => {
    const { attrs, styles } = run({ [customThemesKey("alice")]: cache, [THEME_STORAGE_KEY]: theme.id });
    expect(attrs).toMatchObject({ "data-theme": "team" });
    expect(styles).toHaveLength(0);
  });

  it("on the login page the leftover account's custom theme does not paint", () => {
    const { attrs, styles } = run({ ...signedIn, [THEME_STORAGE_KEY]: theme.id }, "/login");
    expect(attrs).toMatchObject({ "data-theme": "team" });
    expect(styles).toHaveLength(0);
  });

  it("a broken device copy never stops the page from painting a built-in theme", () => {
    const { attrs } = run({ [ACCOUNT_APPEARANCE_OWNER_KEY]: "alice", [customThemesKey("alice")]: "{not json", [THEME_STORAGE_KEY]: "ocean" });
    expect(attrs).toMatchObject({ "data-theme": "ocean" });
  });

  it("a page where styles cannot be added (no document.head) just paints the default", () => {
    const { attrs } = run({ ...signedIn, [THEME_STORAGE_KEY]: theme.id }, undefined, false);
    expect(attrs).toMatchObject({ "data-theme": "team" });
  });
});
