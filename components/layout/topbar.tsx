"use client";

import Link from "@/components/program/link";
import { ChevronDown, ChevronUp, Menu, Trophy } from "lucide-react";
import { motion } from "framer-motion";
import { springSnappy } from "@/lib/motion";
import { ColorModeToggle } from "@/components/theme/color-mode-toggle";
import { TeamSwitcher } from "@/components/team/team-switcher";
import { GlassLayerButton } from "@/components/theme/glass-layer-slider";
import { BRAND } from "@/config/brand";
import { useTopbarCollapsed } from "@/lib/topbar-collapse";

// The phone and tablet top bar (hidden from lg up, where the sidebar is always shown).
// T-315: it collapses to a small pill (the handle under the bar), remembered on this device, so a page like Practice Scouting gets the room back.
const STICKY = "sticky top-[max(0.75rem,env(safe-area-inset-top))] z-[var(--z-topbar)] lg:hidden";

export function Topbar({ onMenuClick }: { onMenuClick: () => void }) {
  const [collapsed, setCollapsed] = useTopbarCollapsed();

  if (collapsed) {
    return (
      <div data-topbar data-collapsed="" className={`${STICKY} pointer-events-none mb-2 flex justify-center`}>
        <motion.button
          type="button"
          whileTap={{ scale: 0.92 }}
          transition={springSnappy}
          onClick={() => setCollapsed(false)}
          aria-label="Show the top bar"
          aria-expanded={false}
          data-testid="topbar-expand"
          className="glass-pill touch-compact pointer-events-auto relative flex h-7 w-14 items-center justify-center text-[var(--muted-foreground)] after:absolute after:-inset-x-2 after:-inset-y-2 hover:text-[var(--foreground)]"
        >
          <ChevronDown className="h-4 w-4" />
        </motion.button>
      </div>
    );
  }

  return (
    <div data-topbar className={`${STICKY} mb-4`}>
      <div className="glass-panel flex items-center justify-between gap-3 p-3">
        {/* The product name shows from tablet width up only: on a phone it squeezed the team switcher until its number stacked one digit per line (Bug 8). */}
        <Link href="/dashboard" className="flex shrink-0 items-center gap-2" aria-label={BRAND.name}>
          <span
            className="flex h-8 w-8 items-center justify-center rounded-lg"
            style={{ background: "var(--theme-gradient)" }}
          >
            <Trophy className="h-4 w-4 text-[var(--color-primary-foreground)]" />
          </span>
          <span className="hidden text-sm font-semibold sm:inline">{BRAND.name}</span>
        </Link>
        <div className="flex min-w-0 items-center gap-2">
          {/* T-294 / T-299: no connection chip and no program chip here any more; a phone is too narrow for them (the menu button was pushed
              off-screen, T-291). The sidebar menu shows both. The sun/moon is the light/dark mode only. */}
          <TeamSwitcher compact />
          <ColorModeToggle compact />
          <GlassLayerButton compact side="bottom" />
          <motion.button
            whileTap={{ scale: 0.92 }}
            transition={springSnappy}
            onClick={onMenuClick}
            className="glass-pill flex h-11 w-11 items-center justify-center"
            aria-label="Open menu"
          >
            <Menu className="h-[18px] w-[18px]" />
          </motion.button>
        </div>
      </div>
      {/* The collapse handle hangs in the gap under the bar (it never covers the page); a 44px touch area through an invisible ::after. */}
      <button
        type="button"
        onClick={() => setCollapsed(true)}
        aria-label="Hide the top bar"
        aria-expanded
        data-testid="topbar-collapse"
        className="glass-pill touch-compact absolute left-1/2 top-full flex h-4 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center text-[var(--muted-foreground)] after:absolute after:-inset-x-2 after:-inset-y-3.5 hover:text-[var(--foreground)]"
      >
        <ChevronUp className="h-3 w-3" />
      </button>
    </div>
  );
}
