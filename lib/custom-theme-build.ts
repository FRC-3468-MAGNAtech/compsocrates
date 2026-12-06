// Custom themes (T-006 step 3), part two: a stored CustomTheme -> the same `ThemeDefinition` the built-in themes are, its CSS, and the contrast check
// the editor runs before it saves. Built with `gradientTheme`, once per mode (each mode's own colors), so a custom theme is fitted for readable text
// exactly like a built-in gradient theme; the guard (lib/theme-contrast.ts) then measures the result independently.

import { gradientTheme, type ThemeDefinition, type ThemeTokens } from "@/lib/theme-tokens";
import { auditTheme, failures, type ContrastCheck } from "@/lib/theme-contrast";
import { tokensToCss } from "@/lib/theme-css";
import { CUSTOM_THEME_LIMIT, customThemeProblems, type CustomTheme } from "@/lib/custom-themes";

export function buildCustomTheme(t: CustomTheme): ThemeDefinition {
  const style = t.shape === "radial" ? "radial" : "smooth";
  const base = { id: t.id, name: t.name, tagline: "Your theme", style } as const;
  const dark = gradientTheme({ ...base, stops: t.dark });
  const light = gradientTheme({ ...base, stops: t.light });
  const modes = (d: ThemeDefinition) => d.tokens as { light: ThemeTokens; dark: ThemeTokens };
  const withAngle = (tokens: ThemeTokens): ThemeTokens => (t.shape === "linear" ? { ...tokens, pageAngle: t.angle } : tokens);
  return {
    ...dark,
    tokens: { dark: withAngle(modes(dark).dark), light: withAngle(modes(light).light) },
    backgroundGradient: { dark: dark.backgroundGradient.dark, light: light.backgroundGradient.light },
  };
}

const RULE_PLAIN: Record<string, string> = {
  "body text on glass, page, overlay and solid surfaces": "the main text is hard to read",
  "muted text on glass, page, overlay and solid surfaces": "the secondary text is hard to read",
  "text on accent buttons (whole gradient, primary, accent)": "the text on buttons is hard to read",
  "accent fills against the page": "the colors blend into the page",
  "secondary color against the page": "the secondary color blends into the page",
  "focus ring on every surface": "the keyboard focus outline is hard to see",
  "connection status dots on the solid chip": "the connection status dots are hard to see",
};

/**
 * The contrast check at save time: the same audit the build runs on every built-in theme. Returns one sentence per failing mode and rule
 * ("In dark mode the text on buttons is hard to read."), empty when the theme is readable everywhere. A theme with problems is not saved.
 */
export function customThemeContrastProblems(t: CustomTheme): string[] {
  return describeContrastFailures(auditTheme(buildCustomTheme(t)));
}

/** The failing checks of an audit as plain sentences, each mode-and-rule pair once. */
export function describeContrastFailures(checks: ContrastCheck[]): string[] {
  const bad = failures(checks);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of bad) {
    const sentence = `In ${c.mode} mode ${RULE_PLAIN[c.rule] ?? c.rule}.`;
    if (!seen.has(sentence)) {
      seen.add(sentence);
      out.push(sentence);
    }
  }
  return out;
}

/** The CSS for a set of custom themes: one rule per theme and mode, the same shape as the built-in rules (lib/theme-css.ts). */
export function customThemesCss(themes: CustomTheme[]): string {
  return themes
    .flatMap((t) => {
      const def = buildCustomTheme(t);
      const tokens = def.tokens as { light: ThemeTokens; dark: ThemeTokens };
      return [`html[data-theme="${t.id}"][data-mode="dark"]{${tokensToCss(tokens.dark)}}`, `html[data-theme="${t.id}"][data-mode="light"]{${tokensToCss(tokens.light)}}`];
    })
    .join("\n");
}

/**
 * Everything the editor checks before saving, in the order the person should fix it: the form's own problems first, then (only for a well-formed theme)
 * the limit and the contrast check. Empty = it can be saved. `existing` is the account's list (the theme being edited may be in it).
 */
export function customThemeSaveProblems(t: CustomTheme, existing: CustomTheme[]): string[] {
  const form = customThemeProblems(t);
  if (form.length > 0) return form;
  if (!existing.some((e) => e.id === t.id) && existing.length >= CUSTOM_THEME_LIMIT) return [`You can have up to ${CUSTOM_THEME_LIMIT} custom themes. Delete one to make room.`];
  return customThemeContrastProblems(t);
}
