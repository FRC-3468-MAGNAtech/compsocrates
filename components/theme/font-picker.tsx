"use client";

import { useId, useSyncExternalStore } from "react";
import { FONT_CHOICES, DEFAULT_FONT_ID } from "@/config/fonts";
import { chooseFont, currentFont, subscribeFont } from "@/lib/font-css";
import { cn } from "@/lib/utils";
import { useOptionalAppTheme } from "@/components/theme/theme-provider";

/**
 * T-006 step 1: Settings > Appearance > Font. One choice for the whole app, kept on this device and applied at once (and before first paint on the next visit). It does not depend on the
 * theme. The server and the first client render show the default; the saved choice is read from the page right after (no mismatch).
 */
export function FontPicker() {
  const labelId = useId();
  const selected = useSyncExternalStore(subscribeFont, () => currentFont(), () => DEFAULT_FONT_ID);
  const appTheme = useOptionalAppTheme();
  // With an account (and "All my devices") the choice is saved to the account as well, so it follows the person; otherwise it stays on this device.
  const synced = appTheme !== null && appTheme.scopeAvailable && appTheme.scope === "account";
  const pick = (id: string) => (appTheme ? appTheme.saveFont(id) : chooseFont(id));
  return (
    <section aria-labelledby={labelId} className="flex flex-col gap-2" data-testid="font-picker">
      <h3 id={labelId} className="text-sm font-semibold">
        Font
      </h3>
      <div role="radiogroup" aria-labelledby={labelId} className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {FONT_CHOICES.map((f) => {
          const active = selected === f.id;
          return (
            <button
              key={f.id}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`font-option-${f.id}`}
              onClick={() => pick(f.id)}
              className={cn("glass-card flex min-h-11 flex-col items-start gap-0.5 p-3 text-left transition-colors", active && "ring-2 ring-[var(--color-primary)]")}
            >
              {/* The sample is drawn in the font itself, so the choice can be judged before it is picked. */}
              <span className="text-sm font-medium" style={{ fontFamily: f.stack }}>
                {f.label}
              </span>
              <span className="text-xs text-[var(--muted-foreground)]">{f.note}</span>
            </button>
          );
        })}
      </div>
      <p className="text-xs text-[var(--muted-foreground)]">
        {synced ? "Applies to the whole app, with any theme. Saved to your account, so it follows you to your other devices." : "Applies to the whole app on this device, with any theme."}
      </p>
    </section>
  );
}
