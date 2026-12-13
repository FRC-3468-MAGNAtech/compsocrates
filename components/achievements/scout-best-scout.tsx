"use client";

import { useState } from "react";
import { ThumbsUp, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { bestScoutSeasonNote } from "@/lib/achievements/showcase-season";
import { useBestScoutSeason, type NamedStandingRow, type RecommendTools } from "@/lib/achievements/use-achievements";

/**
 * T-378 (the owner, 2026-12-13): one scout's Best Scout ranking and the Recommend button, inside that scout's details on Scout Accuracy, in place of the separate
 * "Recommend a scout" and "Best Scout standings" panels. The ranking is for staff (`showStandings`, as the standings panel was); the button for whoever may
 * recommend (`recommend`), with the same limit, and saving replaces the person's own picks as before.
 */
export function ScoutBestScout({
  uid,
  name,
  showStandings,
  rows,
  failed,
  recommend,
}: {
  uid: string;
  name: string;
  showStandings: boolean;
  rows: NamedStandingRow[] | null;
  failed: boolean;
  recommend: RecommendTools | null;
}) {
  const seasonNote = bestScoutSeasonNote(useBestScoutSeason());
  const [picked, setPicked] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = picked ?? recommend?.selected ?? [];
  const canRecommend = !!recommend && recommend.choices.some((c) => c.uid === uid);
  if (!showStandings && !canRecommend) return null;

  const row = rows?.find((r) => r.uid === uid) ?? null;
  const on = current.includes(uid);
  const full = !!recommend && current.length >= recommend.limit;

  const toggle = async () => {
    if (!recommend) return;
    const next = on ? current.filter((u) => u !== uid) : [...current, uid];
    setSaving(true);
    setError(null);
    try {
      await recommend.save(next);
      setPicked(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save your recommendation.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mt-5 flex flex-col gap-2" aria-label="Best Scout" data-testid="scout-best-scout">
      <h3 className="text-sm font-semibold">Best Scout</h3>
      {showStandings && (
        <div className="glass-card flex flex-wrap items-center gap-2 p-3 text-sm">
          {failed ? (
            <span className="text-[var(--muted-foreground)]">The Best Scout settings couldn&apos;t be loaded. Reload the page to try again.</span>
          ) : !rows ? (
            <span className="text-[var(--muted-foreground)]">Loading…</span>
          ) : !row ? (
            <span className="text-[var(--muted-foreground)]">{name} is not eligible for Best Scout. An admin chooses who is eligible.</span>
          ) : row.status === "ranked" ? (
            <>
              {row.rank === 1 && <Trophy className="h-4 w-4 text-[var(--color-primary)]" aria-label="Leader" />}
              <span className="font-semibold">
                Rank {row.rank} of {rows.filter((r) => r.status === "ranked").length}
              </span>
              {row.recommended && <ThumbsUp className="h-4 w-4 text-[var(--muted-foreground)]" aria-label="Recommended" />}
              <span className="ml-auto font-mono tabular-nums">score {row.score.toFixed(1)}</span>
            </>
          ) : (
            <span>
              Not ranked yet: {row.sessions} of {row.needed} practice sessions.
            </span>
          )}
          <p className="w-full text-xs text-[var(--muted-foreground)]">{seasonNote}</p>
        </div>
      )}
      {canRecommend && recommend && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant={on ? "glass" : "primary"} className="min-h-11 gap-2" disabled={saving || (!on && full)} onClick={() => void toggle()} data-testid="scout-recommend">
            <ThumbsUp className="h-4 w-4" aria-hidden />
            {saving ? "Saving…" : on ? "Recommended (tap to take back)" : "Recommend for Best Scout"}
          </Button>
          <span className="text-xs text-[var(--muted-foreground)]">
            {current.length} of {recommend.limit} picked{!on && full ? "; take one back to pick another" : ""}. Nobody sees who recommended them.
          </span>
          {error && (
            <p role="alert" className="w-full text-sm text-red-400">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
