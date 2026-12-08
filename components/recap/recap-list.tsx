"use client";

import { Clapperboard, Trophy } from "lucide-react";
import Link from "@/components/program/link";
import { GlassPanel } from "@/components/ui/glass-panel";
import { GlassSkeletonGrid } from "@/components/ui/glass-skeleton";
import type { MyRecaps } from "@/lib/recap/use-recap";

/** The Recap page body, as plain props: your recaps, one per game, newest first (T-203; a recap stays here once it is open), and the games still running. */
export function RecapList({ state }: { state: MyRecaps }) {
  if (state.status === "loading") return <GlassSkeletonGrid />;
  if (!state.eligible) {
    return (
      <GlassPanel data-testid="recap-ineligible" className="py-10 text-center text-sm text-[var(--muted-foreground)]">
        Recaps are for team members with their own account. Join a team and take part in a season to get one.
      </GlassPanel>
    );
  }
  const { recaps, pending, notes } = state;
  return (
    <div className="flex flex-col gap-5">
      {notes.length > 0 && (
        <p role="status" data-testid="recap-notes" className="text-xs text-[var(--muted-foreground)]">
          {notes.join(" ")}
        </p>
      )}
      {recaps.length === 0 ? (
        <GlassPanel data-testid="recap-empty" className="py-10 text-center text-sm text-[var(--muted-foreground)]">
          No recap yet. One opens when the Championship of a season you took part in has ended.
        </GlassPanel>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="recap-list">
          {recaps.map((r) => (
            <li key={r.gameId}>
              <Link href={`/recap/${encodeURIComponent(r.gameId)}`} data-testid={`recap-link-${r.gameId}`} className="glass-card flex min-h-11 items-center gap-3 p-4">
                <Clapperboard className="h-5 w-5 shrink-0 text-[var(--muted-foreground)]" aria-hidden />
                <span className="flex-1">
                  <span className="block font-medium">{r.name}</span>
                  <span className="block text-xs text-[var(--muted-foreground)]">
                    {r.parts.length === 1 ? "1 screen" : `${r.parts.length} screens`}
                    {r.dateEnd ? ` · season ended ${r.dateEnd}` : ""}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link href="/recap/awards" data-testid="recap-awards-link" className="glass-card flex min-h-11 items-center gap-3 p-4">
        <Trophy className="h-5 w-5 shrink-0 text-[var(--muted-foreground)]" aria-hidden />
        <span className="flex-1">
          <span className="block font-medium">Awards</span>
          <span className="block text-xs text-[var(--muted-foreground)]">Your team&apos;s awards, including banquet awards</span>
        </span>
      </Link>
      {recaps.length > 0 && (
        <p data-testid="recap-forms-hint" className="text-xs text-[var(--muted-foreground)]">
          Screens for the forms you filled in are added when you open a recap.
        </p>
      )}
      {pending.length > 0 && (
        <p data-testid="recap-pending" className="text-xs text-[var(--muted-foreground)]">
          Opens when the season ends: {pending.map((p) => p.name).join(", ")}.
        </p>
      )}
    </div>
  );
}
