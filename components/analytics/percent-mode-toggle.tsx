"use client";

import { cn } from "@/lib/utils";
import { percentModeName, type PercentMode } from "@/lib/analytics/percent-mode";

const MODES: PercentMode[] = ["similarity", "difference"];

/** T-388: Similarity / Difference, the one choice every scout comparison follows (kept in this browser). */
export function PercentModeToggle({ mode, onChange, className }: { mode: PercentMode; onChange: (mode: PercentMode) => void; className?: string }) {
  return (
    <div role="group" aria-label="Show similarity or difference" className={cn("glass-pill inline-flex rounded-full p-1", className)} data-testid="percent-mode-toggle">
      {MODES.map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          onClick={() => onChange(m)}
          className={cn(
            "min-h-9 rounded-full px-3 text-xs font-medium transition-colors pointer-coarse:min-h-11",
            mode === m ? "bg-[var(--color-primary)] text-[var(--color-primary-foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
          )}
        >
          {percentModeName(m)}
        </button>
      ))}
    </div>
  );
}
