"use client";

import Link from "@/components/program/link";
import { Menu, Trophy } from "lucide-react";
import { motion } from "framer-motion";
import { springSnappy } from "@/lib/motion";
import { ColorModeToggle } from "@/components/theme/color-mode-toggle";
import { TeamSwitcher } from "@/components/team/team-switcher";
import { GlassLayerButton } from "@/components/theme/glass-layer-slider";
import { BRAND } from "@/config/brand";

export function Topbar({ onMenuClick }: { onMenuClick: () => void }) {
  return (
    <div data-topbar className="glass-panel sticky top-[max(0.75rem,env(safe-area-inset-top))] z-[var(--z-topbar)] mb-4 flex items-center justify-between gap-3 p-3 lg:hidden">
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
  );
}
