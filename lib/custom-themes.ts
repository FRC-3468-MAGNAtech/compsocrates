// Custom themes (T-006 step 3): a person's own gradient themes. Pure data and rules here (no React, no DOM); the builder that turns one into a
// full `ThemeDefinition` and its CSS is lib/custom-theme-build.ts.
//
// A custom theme is two to four colours per mode (light and dark are edited separately), a shape (linear with an angle, or radial) and a name.
// Up to CUSTOM_THEME_LIMIT per account. Where they live:
//   - Firestore `users/{uid}.customThemes` (an array of CustomTheme): the account's copy, synced across devices. The account's chosen theme id
//     may be one of them (`custom-xxxxxxxx`).
//   - A per-account copy on this device (`customThemes:<uid>`, with the generated CSS), so the pre-paint script can paint the first frame in a
//     custom theme before anything loads (lib/theme-css.ts). The owner marker (lib/account-appearance.ts) names whose copy may be read.
// A custom theme is saved only when its contrast check passes (lib/custom-theme-build.ts), so every one the app paints is readable.

import { storageKey } from "@/config/brand";

export const CUSTOM_THEME_LIMIT = 5;
export const CUSTOM_STOPS_MIN = 2;
export const CUSTOM_STOPS_MAX = 4;
export const CUSTOM_NAME_MAX = 30;

export type CustomShape = "linear" | "radial";

export type CustomTheme = {
  /** `custom-` plus 8 lowercase letters or digits; stable, never reused for another theme of the account. */
  id: string;
  name: string;
  shape: CustomShape;
  /** Direction of a linear gradient in degrees, 0 to 359 (CSS convention: 90 = left to right, 180 = top to bottom). Ignored when radial. */
  angle: number;
  /** `#rrggbb`, two to four, in order. The dark and light modes have their own colours. */
  dark: string[];
  light: string[];
};

export const DEFAULT_CUSTOM_ANGLE = 135;

const ID_PATTERN = /^custom-[a-z0-9]{8}$/;
const HEX = /^#[0-9a-f]{6}$/;

export const isCustomThemeId = (value: unknown): value is string => typeof value === "string" && ID_PATTERN.test(value);

/** `#RRGGBB` or `#rrggbb` -> lowercase `#rrggbb`; anything else null. */
export function normalizeHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  return HEX.test(v) ? v : null;
}

function normalizeStops(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    const hex = normalizeHex(item);
    if (!hex) return null;
    out.push(hex);
  }
  return out.length >= CUSTOM_STOPS_MIN && out.length <= CUSTOM_STOPS_MAX ? out : null;
}

/** One stored theme, or null when it is not a usable theme (nothing is repaired: a broken theme is dropped, never half-applied). */
export function parseCustomTheme(raw: unknown): CustomTheme | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!isCustomThemeId(r.id)) return null;
  const name = typeof r.name === "string" ? r.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > CUSTOM_NAME_MAX) return null;
  const dark = normalizeStops(r.dark);
  const light = normalizeStops(r.light);
  if (!dark || !light) return null;
  const shape: CustomShape = r.shape === "radial" ? "radial" : "linear";
  const angle = typeof r.angle === "number" && Number.isFinite(r.angle) ? ((Math.round(r.angle) % 360) + 360) % 360 : DEFAULT_CUSTOM_ANGLE;
  return { id: r.id, name, shape, angle, dark, light };
}

/** The account's list: invalid entries and repeated ids dropped, at most CUSTOM_THEME_LIMIT kept (the first ones). Never throws. */
export function parseCustomThemes(raw: unknown): CustomTheme[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CustomTheme[] = [];
  for (const item of raw) {
    const t = parseCustomTheme(item);
    if (!t || seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
    if (out.length >= CUSTOM_THEME_LIMIT) break;
  }
  return out;
}

/** What is wrong with a theme the editor is about to save, in words for the person; empty when it is well formed (the contrast check is separate). */
export function customThemeProblems(t: CustomTheme): string[] {
  const out: string[] = [];
  const name = t.name.trim();
  if (!name) out.push("Give the theme a name.");
  else if (name.length > CUSTOM_NAME_MAX) out.push(`The name can be at most ${CUSTOM_NAME_MAX} characters.`);
  for (const [mode, stops] of [["dark", t.dark], ["light", t.light]] as const) {
    if (stops.length < CUSTOM_STOPS_MIN || stops.length > CUSTOM_STOPS_MAX) out.push(`The ${mode} mode needs ${CUSTOM_STOPS_MIN} to ${CUSTOM_STOPS_MAX} colors.`);
    else if (stops.some((c) => normalizeHex(c) === null)) out.push(`Every ${mode} mode color must be a valid color.`);
  }
  if (t.shape === "linear" && !(Number.isInteger(t.angle) && t.angle >= 0 && t.angle < 360)) out.push("The angle must be a whole number from 0 to 359.");
  return out;
}

/** A fresh id that no theme in `taken` has. `random` is injectable so tests are deterministic. */
export function newCustomThemeId(taken: Iterable<string>, random: () => number = Math.random): string {
  const used = new Set(taken);
  for (let i = 0; i < 50; i++) {
    let suffix = "";
    while (suffix.length < 8) suffix += Math.floor(random() * 36).toString(36);
    const id = `custom-${suffix}`;
    if (!used.has(id)) return id;
  }
  throw new Error("Could not find a free theme id.");
}

/** A starting point for the editor: a pleasant blue-to-pink gradient, the same colors in both modes. */
export function blankCustomTheme(id: string): CustomTheme {
  const stops = ["#3b82f6", "#ec4899"];
  return { id, name: "My theme", shape: "linear", angle: DEFAULT_CUSTOM_ANGLE, dark: [...stops], light: [...stops] };
}

// ---------------------------------------------------------------------------
// This device's copy (for the pre-paint script and for a first paint before the profile loads).

export const CUSTOM_THEMES_KEY_BASE = storageKey("customThemes");

export const customThemesKey = (uid: string): string => `${CUSTOM_THEMES_KEY_BASE}:${uid}`;

export const CUSTOM_THEME_STYLE_ID = "custom-theme-css";

type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** The device copy for this account: its themes (validated again) and the CSS saved with them. Anything unreadable is "none". */
export function readCustomThemeCache(uid: string, storage: KeyValueStorage | null = defaultStorage()): { themes: CustomTheme[]; css: string } {
  try {
    const raw = storage?.getItem(customThemesKey(uid));
    if (!raw) return { themes: [], css: "" };
    const json = JSON.parse(raw) as { themes?: unknown; css?: unknown } | null;
    const themes = parseCustomThemes(json?.themes);
    return { themes, css: themes.length > 0 && typeof json?.css === "string" ? json.css : "" };
  } catch {
    return { themes: [], css: "" };
  }
}

/** An empty list removes the copy, so an account without custom themes leaves nothing behind. */
export function writeCustomThemeCache(uid: string, themes: CustomTheme[], css: string, storage: KeyValueStorage | null = defaultStorage()): void {
  try {
    if (themes.length === 0) storage?.removeItem(customThemesKey(uid));
    else storage?.setItem(customThemesKey(uid), JSON.stringify({ themes, css }));
  } catch {
    // storage blocked: the themes still apply this session
  }
}
