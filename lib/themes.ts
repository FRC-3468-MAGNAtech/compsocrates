// The theme registry (P18). Three kinds of theme, one `ThemeDefinition` shape (lib/theme-tokens.ts):
//   solid     one accent family, with a light and a dark token set
//   gradient  a Discord-style two/three-color gradient on the page, buttons, tabs and progress bars; light and dark
//   flag      a pride flag's color sequence; ONE fixed token set, the light/dark choice does not apply
//
// Ids are stored in users/{uid}.themeId and localStorage, so existing ids ("team", "compsocrates", ...) never change. A stored id that is no longer in the registry (a removed theme) falls back to the default theme: see `isThemeId` / `getTheme`.
// To add a theme: add an entry here. The contrast guard (lib/theme-contrast.ts, run by the unit tests and by
// `npm run build`) fails if any mode of it is illegible, and the picker, CSS and e2e test pick it up automatically.

import { BRAND } from "../config/brand";
import { flagTheme, gradientTheme, solidTheme, type ColorMode, type Surfaces, type ThemeDefinition, type ThemeKind } from "./theme-tokens";
import { mix, rgbTriple } from "./theme-color";
import type { HuePath } from "./oklab";
import type { GradientStyle } from "./theme-gradient";

export type { ColorMode, ColorModePreference, ThemeDefinition, ThemeKind, ThemeTokens } from "./theme-tokens";
export { hasModes, pageBackground, tokensFor } from "./theme-tokens";

// ---------------------------------------------------------------------------
// Solid

const solid: ThemeDefinition[] = [
  // The original theme keeps its original dark surfaces exactly (the `surfaces` overrides below are the old CSS values).
  solidTheme({
    id: "team",
    name: "Team Colors",
    tagline: "Red & Gold — MAGNAtech default",
    primary: "#e11d3c",
    accent: "#ff7a45",
    secondary: "#f5b400",
    glow: "#e11d3c",
    dark: {
      textOnAccent: "#fff7ed",
      surfaces: {
        background: "#17070c",
        foreground: "#f7ede2",
        mutedForeground: "#c9b8ae",
        blobs: ["#3a0d16", "#1a0a12", "#241102"],
        glassBg: "rgba(255, 255, 255, 0.07)",
        glassBgStrong: "rgba(255, 255, 255, 0.11)",
        glassBorder: "rgba(255, 255, 255, 0.14)",
        overlayColor: "#17070c",
        overlayBorder: "rgba(255, 255, 255, 0.18)",
      },
    },
    light: { textOnAccent: "#fff7ed" },
  }),
  // Recreation of CompSocrates's own palette (CS `light-compsocrates` / `dark-compsocrates`: primary #c42221, accent #8b1818,
  // dark page #0f1117 on surface #171a22). Added next to the app themes, not instead of them (vault/ROUTES D9).
  // The accent #8b1818 is too dark to read on the dark page, so dark mode lifts accent and secondary to lighter reds.
  solidTheme({
    id: "compsocrates",
    name: "CompSocrates",
    tagline: "CompSocrates red",
    primary: "#c42221",
    accent: "#8b1818",
    secondary: "#e5484d",
    glow: "#c42221",
    dark: {
      primary: "#d63a39",
      accent: "#e5484d",
      secondary: "#f08a8c",
      textOnAccent: "#ffffff",
      surfaces: {
        background: "#0f1117",
        foreground: "#e5e7eb",
        mutedForeground: "#cbd5e1",
        blobs: ["#2a0f10", "#12141b", "#1c1012"],
        glassBg: "rgba(255, 255, 255, 0.06)",
        glassBgStrong: "rgba(255, 255, 255, 0.1)",
        glassBorder: "rgba(255, 255, 255, 0.13)",
        overlayColor: "#171a22",
        overlayBorder: "rgba(255, 255, 255, 0.18)",
      },
    },
    light: { textOnAccent: "#ffffff" },
  }),
  solidTheme({ id: "evergreen", name: "Evergreen", tagline: "Forest green", primary: "#16a34a", accent: "#84cc16", secondary: "#a3e635" }),
  solidTheme({ id: "ocean", name: "Ocean", tagline: "Deep blue", primary: "#2563eb", accent: "#06b6d4", secondary: "#38bdf8" }),
  solidTheme({ id: "amethyst", name: "Amethyst", tagline: "Royal purple", primary: "#9333ea", accent: "#c084fc", secondary: "#e879f9" }),
  solidTheme({ id: "blossom", name: "Blossom", tagline: "Soft pink", primary: "#ec4899", accent: "#f9a8d4", secondary: "#fda4af" }),
  // Neutrals: the accent is black / white / gray where the surface lets it be seen, and steps to graphite or ink where it can't
  // (black on a black page, white on a white page), so buttons, rings and glow stay visible in both modes.
  solidTheme({
    id: "obsidian",
    name: "Obsidian",
    tagline: "Black",
    primary: "#18181b",
    accent: "#3f3f46",
    secondary: "#a1a1aa",
    tint: "#52525b",
    dark: { primary: "#71717a", accent: "#a1a1aa", secondary: "#d4d4d8", glow: "#e4e4e7" },
    light: { glow: "#18181b" },
  }),
  solidTheme({
    id: "pearl",
    name: "Pearl",
    tagline: "White",
    primary: "#78716c",
    accent: "#57534e",
    secondary: "#a8a29e",
    tint: "#a8a29e",
    dark: { primary: "#e7e5e4", accent: "#ffffff", secondary: "#d6d3d1", glow: "#f5f5f4" },
    light: { glow: "#78716c" },
  }),
  solidTheme({ id: "slate", name: "Slate", tagline: "Gray", primary: "#475569", accent: "#64748b", secondary: "#94a3b8", tint: "#64748b", dark: { primary: "#64748b", accent: "#94a3b8", secondary: "#cbd5e1" } }),
];

// ---------------------------------------------------------------------------
// Legacy (T-006 step 2): the colors of the previous app's own themes, read from the git tag `live-before-v2` (`app/utils/themes.ts`), not from memory. Each old theme was one flat
// look: a page color, a card ("surface") color, text and muted text, one primary and one accent. A family that had a light AND a dark version there has both here; a family that had
// only one gets the other mode from the same two accents on the standard surfaces (the old app had no such mode, so it is an addition, not a copy). The old app's layout, radius and
// font stack are NOT copied: the Classic font (Settings > Appearance > Font) is its type. The old pride and layout presets are not repeated here (pride has its own group).

type LegacyLook = { bg: string; surface: string; text: string; muted: string };

const rgbaOf = (hex: string, alpha: number) => `rgba(${rgbTriple(hex)}, ${alpha})`;

/** The old flat look as glass-layer surfaces: the page is the old page color, a card is the old surface color almost opaque, with a hairline of the text color. */
function legacySurfaces(look: LegacyLook, tint: string, mode: ColorMode): Partial<Surfaces> {
  const wash = mode === "light" ? 0.06 : 0.1;
  return {
    background: look.bg,
    foreground: look.text,
    mutedForeground: look.muted,
    blobs: [mix(look.bg, tint, wash), mix(look.bg, look.surface, 0.6), mix(look.bg, tint, wash / 2)],
    glassBg: rgbaOf(look.surface, mode === "light" ? 0.92 : 0.86),
    glassBgStrong: rgbaOf(look.surface, mode === "light" ? 0.98 : 0.94),
    glassBorder: rgbaOf(look.text, mode === "light" ? 0.12 : 0.14),
    overlayColor: look.surface,
    overlayBorder: rgbaOf(look.text, mode === "light" ? 0.18 : 0.2),
    // The opaque chip (status dots sit on it) is the old surface lightened toward white in light mode: the old saturated mid-tones (Deep Purple, Deep Red) are too dark for a green dot to read.
    surfaceSolid: mode === "light" ? mix(look.surface, "#ffffff", 0.45) : look.surface,
  };
}

function legacyTheme(spec: { id: string; name: string; tagline: string; primary: string; accent: string; light?: LegacyLook; dark?: LegacyLook }): ThemeDefinition {
  const def = solidTheme({
    id: spec.id,
    name: spec.name,
    tagline: spec.tagline,
    primary: spec.primary,
    accent: spec.accent,
    secondary: mix(spec.primary, "#ffffff", 0.35),
    glow: spec.primary,
    light: spec.light ? { surfaces: legacySurfaces(spec.light, spec.primary, "light") } : {},
    dark: spec.dark ? { surfaces: legacySurfaces(spec.dark, spec.primary, "dark") } : {},
  });
  return { ...def, kind: "legacy" };
}

const OLD_LIGHT = { text: "#111827", surface: "#ffffff" };
const OLD_DARK = { text: "#e5e7eb", muted: "#cbd5e1" };

const legacy: ThemeDefinition[] = [
  legacyTheme({
    id: "legacy-red",
    name: "Legacy Red",
    tagline: "The old red, light or dark",
    primary: "#c42221",
    accent: "#8b1818",
    light: { ...OLD_LIGHT, bg: "#f3f4f6", muted: "#4b5563" },
    dark: { ...OLD_DARK, bg: "#0f1117", surface: "#171a22" },
  }),
  legacyTheme({ id: "legacy-atlantic", name: "Legacy Atlantic", tagline: "The old blue", primary: "#1463c2", accent: "#0c3f8a", light: { ...OLD_LIGHT, bg: "#eff6ff", muted: "#334155" } }),
  legacyTheme({ id: "legacy-emerald", name: "Legacy Emerald", tagline: "The old green", primary: "#0f8a5f", accent: "#0b5d42", light: { ...OLD_LIGHT, bg: "#ecfdf5", muted: "#334155" } }),
  legacyTheme({ id: "legacy-amber", name: "Legacy Amber", tagline: "The old amber", primary: "#b36b00", accent: "#7a4a00", light: { ...OLD_LIGHT, bg: "#fffbeb", muted: "#374151" } }),
  legacyTheme({
    id: "legacy-deep-purple",
    name: "Legacy Deep Purple",
    tagline: "The old purple, light or dark",
    primary: "#5b2a86",
    accent: "#3f1d63",
    light: { bg: "#ddcbe9", surface: "#ceb5df", text: "#1f0e33", muted: "#3a1e56" },
    dark: { bg: "#1a102a", surface: "#24163a", text: "#efe9ff", muted: "#d8c8ff" },
  }),
  legacyTheme({
    id: "legacy-deep-red",
    name: "Legacy Deep Red",
    tagline: "The old crimson, light or dark",
    primary: "#8a1f2d",
    accent: "#621520",
    light: { bg: "#e7c4cb", surface: "#dca7b1", text: "#2f0f14", muted: "#4a1a24" },
    dark: { bg: "#1f0b0f", surface: "#2b1016", text: "#ffe7eb", muted: "#f0c7cf" },
  }),
  legacyTheme({ id: "legacy-indigo", name: "Legacy Indigo", tagline: "The old night blue", primary: "#7c87ff", accent: "#4953d8", dark: { ...OLD_DARK, bg: "#0d1326", surface: "#131b33" } }),
  legacyTheme({ id: "legacy-forest", name: "Legacy Forest", tagline: "The old night green", primary: "#3ebd87", accent: "#20885e", dark: { ...OLD_DARK, bg: "#0f1e1a", surface: "#152823" } }),
  legacyTheme({ id: "legacy-copper", name: "Legacy Copper", tagline: "The old night copper", primary: "#f48f4f", accent: "#c8642c", dark: { text: "#e5e7eb", muted: "#d1d5db", bg: "#1a1310", surface: "#241b16" } }),
];

// ---------------------------------------------------------------------------
// Gradients

// P32: the stops were retuned so the shift is plain to see: every pair is at least 0.22 apart in OKLab (lib/themes.test.ts enforces
// it), several ends moved further round the hue wheel (Nebula's blue is now a sky blue, Ember reaches amber, Sunset reaches fuchsia).
// The gradient between them, and its middle, is computed in OKLCH (lib/theme-tokens.ts), so it never goes muddy.
const gradients: ThemeDefinition[] = [
  gradientTheme({ id: "nebula", name: "Nebula", tagline: "Purple to sky blue", stops: ["#9333ea", "#0ea5e9"] }),
  gradientTheme({ id: "lagoon", name: "Lagoon", tagline: "Blue to green", stops: ["#0ea5e9", "#22c55e"] }),
  gradientTheme({ id: "ember", name: "Ember", tagline: "Red to amber", stops: ["#dc2626", "#fbbf24"] }),
  gradientTheme({ id: "sunset", name: "Sunset", tagline: "Orange to fuchsia", stops: ["#fb923c", "#d946ef"] }),
  gradientTheme({ id: "aurora", name: "Aurora", tagline: "Green to purple", stops: ["#10b981", "#8b5cf6"] }),
  gradientTheme({ id: "cotton-candy", name: "Cotton Candy", tagline: "Pink to blue", stops: ["#f472b6", "#60a5fa"] }),
  gradientTheme({ id: "midnight", name: "Midnight", tagline: "Lavender to deep blue", stops: ["#a78bfa", "#1e3a8a"], secondary: "#818cf8" }),
  gradientTheme({ id: "twilight", name: "Twilight", tagline: "Indigo to magenta", stops: ["#6366f1", "#db2777"] }),
  gradientTheme({ id: "glacier", name: "Glacier", tagline: "Cyan to indigo", stops: ["#22d3ee", "#6366f1"] }),
  gradientTheme({ id: "citrus", name: "Citrus", tagline: "Lime to orange", stops: ["#65d30d", "#f97316"] }),
  gradientTheme({ id: "tropical", name: "Tropical", tagline: "Teal to sunshine", stops: ["#14b8a6", "#facc15"] }),
  gradientTheme({ id: "rose-gold", name: "Rose Gold", tagline: "Rose to gold", stops: ["#f43f5e", "#fbbf24"] }),
];

// ---------------------------------------------------------------------------
// Pride flags. Each is the flag's widely recognized color sequence, top to bottom (or hoist to fly).
// Berri / Laurian and Almond / Verian (P32) use the exact colors the team supplied; they were left out of P18 because a flag's colors are
// not something to guess. Every flag's colors are interpolated in OKLCH (lib/oklab.ts); `style` picks how they are painted
// (lib/theme-gradient.ts): smooth (default), banded (stripes with soft edges) or radial (a field with a ring), and `hue` the way round the wheel.

const flag = (id: string, name: string, stops: string[], extra: { style?: GradientStyle; hue?: HuePath; edges?: "soft" | "crisp" } = {}): ThemeDefinition =>
  flagTheme({ id: `pride-${id}`, name: `Pride: ${name}`, tagline: "Fixed colors", stops, ...extra });

const flags: ThemeDefinition[] = [
  flag("rainbow", "Rainbow", ["#e40303", "#ff8c00", "#ffed00", "#008026", "#004dff", "#750787"]),
  // Progress Pride: the chevron (black, brown, light blue, pink, white, from the hoist) then the six stripes.
  flag("progress", "Progress", ["#000000", "#613915", "#74d7ee", "#ffafc8", "#ffffff", "#e40303", "#ff8c00", "#ffed00", "#008026", "#004dff", "#750787"]),
  flag("gay-mlm", "Gay (MLM)", ["#078d70", "#26ceaa", "#98e8c1", "#ffffff", "#7badE2", "#5049cc", "#3d1a78"]),
  flag("lesbian", "Lesbian", ["#d52d00", "#ef7627", "#ff9a56", "#ffffff", "#d162a4", "#b55690", "#a30262"]),
  flag("bisexual", "Bisexual", ["#d60270", "#9b4f96", "#0038a8"]),
  // Pan and Intersex were rendered three ways (smooth OKLCH, soft bands, radial) and judged on screenshots. Their edges are crisp (T-263, T-264): a soft
  // blend between their far-apart hues showed colors the flags do not have (green between yellow and blue, red between yellow and purple).
  flag("pansexual", "Pansexual", ["#ff218c", "#ffd800", "#21b1ff"], { style: "banded", edges: "crisp" }),
  // Seven stripes with a white one in the middle. The fixed glass and text treatment keeps the contrast guard happy across all of it.
  flag("berri-laurian", "Berri / Laurian", ["#335add", "#358df7", "#83e2ff", "#ffffff", "#cd91f3", "#9d54e3", "#563399"], { style: "banded" }),
  flag("almond-verian", "Almond / Verian", ["#95386f", "#de5990", "#f194b1", "#ffffff", "#a885fb", "#aa3bf2", "#bc39d5"], { style: "banded" }),
  flag("demisexual", "Demisexual", ["#000000", "#ffffff", "#6e0071", "#d2d2d2"]),
  flag("omnisexual", "Omnisexual", ["#fe9ace", "#ff53bf", "#200044", "#6760fe", "#8ea6ff"]),
  flag("transgender", "Transgender", ["#5bcefa", "#f5a9b8", "#ffffff", "#f5a9b8", "#5bcefa"]),
  flag("non-binary", "Non-binary", ["#fcf434", "#ffffff", "#9c59d1", "#2c2c2c"]),
  flag("asexual", "Asexual", ["#000000", "#a3a3a3", "#ffffff", "#800080"]),
  flag("aromantic", "Aromantic", ["#3da542", "#a7d379", "#ffffff", "#a9a9a9", "#000000"]),
  flag("genderfluid", "Genderfluid", ["#ff75a2", "#ffffff", "#be18d6", "#000000", "#333ebd"]),
  flag("genderqueer", "Genderqueer", ["#b57edc", "#ffffff", "#4a8123"]),
  flag("agender", "Agender", ["#000000", "#bcc4c7", "#ffffff", "#b7f684", "#ffffff", "#bcc4c7", "#000000"]),
  flag("polysexual", "Polysexual", ["#f714ba", "#01d66a", "#1594f6"]),
  // The intersex flag is a purple ring on a yellow field, not stripes: painted as exactly that (radial).
  flag("intersex", "Intersex", ["#ffd800", "#7902aa"], { style: "radial", edges: "crisp" }),
  flag("bigender", "Bigender", ["#c479a2", "#eda5cd", "#d5c7e8", "#ffffff", "#d5c7e8", "#9ac7e8", "#6d82d1"]),
];

export const themes: ThemeDefinition[] = [...solid, ...legacy, ...gradients, ...flags];

export const defaultThemeId = "team";

/** One group in Settings > Appearance; `description` is an optional line shown under the group's heading. */
export type ThemeGroup = { kind: ThemeKind; label: string; description?: string; themes: ThemeDefinition[] };

// Order in Settings > Appearance: Legacy comes last, below Gradients and Pride (T-242).
export const themeGroups: ThemeGroup[] = [
  { kind: "solid", label: "Solid", themes: solid },
  { kind: "gradient", label: "Gradients", themes: gradients },
  { kind: "flag", label: "Pride", themes: flags },
  {
    kind: "legacy",
    label: "Legacy",
    // T-243: a legacy theme is more than a palette; it also brings back the previous app's look (T-228).
    description: `Besides the colors, these themes bring back the old ${BRAND.name} look, style and design.`,
    themes: legacy,
  },
];

export function isThemeId(id: unknown): id is string {
  return typeof id === "string" && themes.some((t) => t.id === id);
}

export function getTheme(id: string | undefined | null): ThemeDefinition {
  return themes.find((t) => t.id === id) ?? themes[0];
}

/** Flag themes have no light/dark variant. */
export const isFlagTheme = (id: string | undefined | null) => getTheme(id).kind === "flag";
