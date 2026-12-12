"use client";

import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { pageBackground, tokensFor, type ColorMode, type ThemeDefinition } from "@/lib/themes";
import { rgbTriple, parseHex } from "@/lib/theme-color";
import { spring } from "@/lib/motion";

/** A mini glass card painted with the theme's own tokens (in the mode that is showing), so each card is a live preview. */
export function ThemeCard({ theme, mode, active, onSelect, preview = false }: { theme: ThemeDefinition; mode: ColorMode; active: boolean; onSelect?: () => void; preview?: boolean }) {
  const t = tokensFor(theme, mode);
  const glow = (hex: string) => rgbTriple(parseHex(hex));
  const page = theme.flagPicture
    ? theme.flagPicture
    : t.pageStops.length === 1
      ? `radial-gradient(circle at 15% 15%, ${t.blobs[0]}, transparent 62%), radial-gradient(circle at 90% 85%, ${t.blobs[2]}, transparent 60%), ${t.background}`
      : pageBackground(t);
  const gradient = `linear-gradient(135deg, ${t.gradient.join(",")})`;

  return (
    <motion.button
      type="button"
      data-testid="theme-card"
      data-theme-id={theme.id}
      data-kind={theme.kind}
      aria-pressed={active}
      aria-label={`${theme.name}${active ? " (selected)" : ""}`}
      onClick={onSelect}
      // `preview`: a picture of the theme only (the custom theme editor shows one per mode), not something to press.
      disabled={preview}
      whileHover={preview ? undefined : { scale: 1.02 }}
      whileTap={preview ? undefined : { scale: 0.97 }}
      transition={spring}
      className="relative flex flex-col gap-2 rounded-2xl border border-[var(--glass-border)] bg-[var(--surface-solid)] p-2 text-left"
      style={active ? { boxShadow: `0 0 0 2px var(--focus-ring), 0 0 26px 2px rgba(${t.glow}, 0.45)` } : undefined}
    >
      {/* The preview: page background, a glass card on it, a gradient button, and a few lines of text, all in the theme's colors. */}
      <span className="relative flex h-24 flex-col justify-end overflow-hidden rounded-xl p-2" style={{ background: page, colorScheme: t.colorScheme }}>
        <span
          className="flex flex-col gap-1.5 rounded-lg border p-2"
          style={{ background: t.glassBgStrong, borderColor: t.glassBorder, boxShadow: `0 6px 18px -8px rgba(${glow(t.primary)}, 0.5)` }}
        >
          <span className="h-1.5 w-3/5 rounded-full" style={{ background: t.foreground, opacity: 0.85 }} />
          <span className="h-1.5 w-2/5 rounded-full" style={{ background: t.mutedForeground, opacity: 0.7 }} />
          <span className="mt-0.5 flex h-5 w-16 items-center justify-center rounded-full text-[10px] font-semibold" style={{ background: gradient, color: t.primaryForeground }}>
            Aa
          </span>
        </span>
        {active && (
          <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full" style={{ background: gradient, color: t.primaryForeground }}>
            <Check className="h-3 w-3" strokeWidth={3} />
          </span>
        )}
      </span>
      <span className="px-0.5 pb-0.5">
        <span className="block truncate text-sm font-semibold">{theme.name}</span>
        <span className="block truncate text-[11px] text-[var(--muted-foreground)]">{theme.tagline}</span>
      </span>
    </motion.button>
  );
}
