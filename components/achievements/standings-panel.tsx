"use client";

import { useId, useState } from "react";
import { ChevronRight, ThumbsUp, Trophy } from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { bestScoutSeasonNote } from "@/lib/achievements/showcase-season";
import { useBestScoutSeason, type NamedStandingRow } from "@/lib/achievements/use-achievements";

/**
 * T-231: the team's full Best Scout standings for the current season (T-234), for staff (admins, Team Coaches, Team Mentors). Starts collapsed like "Recommend a scout".
 * Ranked scouts first (ties share a rank), then the eligible scouts still short of the minimum practice sessions.
 */
export function StandingsPanel({ rows, failed }: { rows: NamedStandingRow[] | null; failed: boolean }) {
  const bodyId = useId();
  const [open, setOpen] = useState(false);
  const seasonNote = bestScoutSeasonNote(useBestScoutSeason());
  const ranked = rows?.filter((r) => r.status === "ranked") ?? [];
  const waiting = rows?.filter((r) => r.status === "needs-sessions") ?? [];

  return (
    <section aria-label="Best Scout standings" className="flex flex-col gap-3" data-testid="best-scout-standings">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
        <button
          type="button"
          className="flex min-h-11 w-full items-center gap-2 text-left uppercase tracking-wide"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
        >
          <ChevronRight className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden />
          Best Scout standings
        </button>
      </h2>
      {open && (
        <GlassPanel id={bodyId} className="flex flex-col gap-3 text-sm">
          <p className="text-xs text-[var(--muted-foreground)]">
            {seasonNote} For staff. The same score each scout sees for themself: practice accuracy, sessions completed, and real-event accuracy and matches scouted, plus
            the recommendation bonus.
          </p>
          {failed ? (
            <p className="text-[var(--muted-foreground)]" data-testid="standings-failed">
              The Best Scout settings couldn&apos;t be loaded. Reload the page to try again.
            </p>
          ) : !rows ? (
            <div className="glass-card h-16 animate-pulse" />
          ) : rows.length === 0 ? (
            <p className="text-[var(--muted-foreground)]">Nobody on the team is eligible for Best Scout. An admin chooses who is eligible.</p>
          ) : (
            <>
              {ranked.length === 0 ? (
                <p className="text-[var(--muted-foreground)]">Nobody is ranked yet.</p>
              ) : (
                <ol className="flex flex-col gap-1" data-testid="standings-ranked">
                  {ranked.map((r) =>
                    r.status === "ranked" ? (
                      <li key={r.uid} className="flex items-center gap-3 rounded-xl px-2 py-1.5">
                        <span className="w-8 shrink-0 text-right font-mono tabular-nums text-[var(--muted-foreground)]">{r.rank}</span>
                        {r.rank === 1 && <Trophy className="h-4 w-4 shrink-0 text-[var(--color-primary)]" aria-label="Leader" />}
                        <span className="min-w-0 flex-1 truncate font-medium">{r.name}</span>
                        {r.recommended && <ThumbsUp className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" aria-label="Recommended" />}
                        <span className="shrink-0 font-mono tabular-nums">{r.score.toFixed(1)}</span>
                      </li>
                    ) : null
                  )}
                </ol>
              )}
              {waiting.length > 0 && (
                <div className="flex flex-col gap-1" data-testid="standings-waiting">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Not ranked yet</h3>
                  <ul className="flex flex-col gap-1">
                    {waiting.map((r) =>
                      r.status === "needs-sessions" ? (
                        <li key={r.uid} className="flex items-center gap-3 px-2 py-1">
                          <span className="min-w-0 flex-1 truncate">{r.name}</span>
                          <span className="shrink-0 text-xs text-[var(--muted-foreground)]">
                            {r.sessions} of {r.needed} sessions
                          </span>
                        </li>
                      ) : null
                    )}
                  </ul>
                </div>
              )}
            </>
          )}
        </GlassPanel>
      )}
    </section>
  );
}
