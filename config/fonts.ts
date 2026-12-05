/**
 * T-006 step 1: the fonts a person can choose for the whole app, independent of the theme (so it works for every look, now and later). A short curated list, each either a system
 * stack (nothing is downloaded) or an open-licence face self-hosted through `next/font` (app/layout.tsx; the faces are fetched once at build time and served from this site).
 * The default stays Geist. The choice is kept on the device (lib/font-css.ts) and applied before first paint through `data-font` on <html>.
 */

export type FontChoice = {
  /** Stable id (stored on the device; never rename one). */
  id: string;
  label: string;
  /** One line shown under the label. */
  note: string;
  /** The CSS font-family value the page uses for this choice. */
  stack: string;
};

export const DEFAULT_FONT_ID = "geist";

export const FONT_CHOICES: readonly FontChoice[] = [
  { id: "geist", label: "Geist", note: "The app's own face (default).", stack: "var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif" },
  { id: "system", label: "System", note: "Your device's own interface font. Nothing extra to load.", stack: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' },
  { id: "classic", label: "Classic", note: "Trebuchet MS and Segoe UI, as the earlier CompSocrates looked.", stack: '"Trebuchet MS", "Segoe UI", Tahoma, Verdana, sans-serif' },
  { id: "atkinson", label: "Atkinson Hyperlegible", note: "Made for low vision: every letter is easy to tell apart.", stack: 'var(--font-atkinson), ui-sans-serif, system-ui, sans-serif' },
  { id: "mono", label: "Monospace", note: "Every character the same width.", stack: 'var(--font-geist-mono), ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' },
];

const IDS = new Set(FONT_CHOICES.map((f) => f.id));

/** True for one of the curated ids (an own-property check, so "toString" and the like are not fonts). */
export const isFontId = (value: unknown): value is string => typeof value === "string" && IDS.has(value);
