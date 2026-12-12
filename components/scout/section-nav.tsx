"use client";

import { motion } from "framer-motion";
import { spring } from "@/lib/motion";

export type ScoutSection = { id: string; label: string };

/** The anchor id of a group inside a section (the jump row scrolls to it). */
export const groupAnchorId = (sectionId: string, groupId: string): string => `${sectionId}--group-${groupId}`;

/**
 * The sticky section bar (Pre-Match, Autonomous, Teleoperated, ...). T-290: under it, while the section in view has two or more groups (Teleoperated's Hive,
 * Garden and Flower), a second row jumps straight to each group, so a scout moving between them does not have to scroll.
 */
export function SectionNav({ sections, activeId, groups = [] }: { sections: ScoutSection[]; activeId: string | null; groups?: ScoutSection[] }) {
  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="sticky top-[var(--sticky-top)] z-[var(--z-raised)] flex flex-col items-start gap-1.5">
      <div className="glass-pill flex w-full items-center gap-1 overflow-x-auto p-1.5">
        {sections.map((s) => {
          const active = s.id === activeId;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => scrollTo(s.id)}
              className="relative shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-medium"
            >
              {active && (
                <motion.span
                  layoutId="scout-section-nav-pill"
                  transition={spring}
                  className="absolute inset-0 -z-10 rounded-full"
                  style={{
                    background: "var(--theme-gradient)",
                    boxShadow: "0 4px 18px -4px rgba(var(--glow), 0.6)",
                  }}
                />
              )}
              <span className={active ? "text-[var(--color-primary-foreground)]" : "text-[var(--muted-foreground)]"}>
                {s.label}
              </span>
            </button>
          );
        })}
      </div>
      {groups.length > 1 && activeId && (
        <div role="group" aria-label="Jump to" data-testid="section-group-nav" className="glass-pill flex max-w-full items-center gap-1 overflow-x-auto p-1">
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => scrollTo(groupAnchorId(activeId, g.id))}
              className="shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs font-medium text-[var(--foreground)] transition-colors hover:bg-white/10 pointer-coarse:min-h-11 pointer-coarse:px-4"
            >
              {g.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
