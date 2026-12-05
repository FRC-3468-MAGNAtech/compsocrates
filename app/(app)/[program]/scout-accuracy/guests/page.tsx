"use client";

import { useMemo, useState } from "react";
import { Target } from "lucide-react";
import { GameSelect } from "@/components/scout-stats/game-select";
import { GuestLeaderboard } from "@/components/scout-stats/guest-leaderboard";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/lib/auth";
import { useForms } from "@/lib/forms/forms-context";
import { guestLeaderboard } from "@/lib/scout-stats/guests";
import { useScoutStatsSources } from "@/lib/scout-stats/use-scout-stats";

type GuestMode = "trial" | "competitive";

/**
 * T-048: Guest Scout Accuracy, the one accuracy page a guest account opens. The filter is forced: only practice sessions written by guest accounts, grouped by the name each visitor typed;
 * no role filter, no personal mode. It reads the same practice-session and roster readers as Scout Accuracy (nothing new is read). One page for both programs.
 */
export default function GuestScoutAccuracyPage() {
  const { profile } = useAuth();
  const teamId = profile?.teamId ?? null;
  const [mode, setMode] = useState<GuestMode>("trial");
  const { seasons, defaultSeasonId } = useForms();
  const [seasonId, setSeasonId] = useState<string>(defaultSeasonId);
  const sources = useScoutStatsSources(teamId, "only");
  const rows = useMemo(() => guestLeaderboard(sources.sessions, { mode, seasonId: seasonId || null }), [sources.sessions, mode, seasonId]);

  return (
    <div className="flex flex-col gap-6">
      <GlassPanel strong className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: "rgba(var(--glow), 0.16)" }}>
          <Target className="h-5 w-5" style={{ color: "var(--color-primary)" }} />
        </span>
        <div>
          <h1 className="text-lg font-semibold">Guest Scout Accuracy</h1>
          <p className="text-sm text-[var(--muted-foreground)]">How guests did in practice. Each name is one person: two guests who type the same name are counted together.</p>
        </div>
      </GlassPanel>

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={mode} onValueChange={(v) => setMode(v as GuestMode)}>
          <TabsList aria-label="Practice mode">
            <TabsTrigger value="trial">Trial Mode</TabsTrigger>
            <TabsTrigger value="competitive">Competitive Mode</TabsTrigger>
          </TabsList>
        </Tabs>
        <GameSelect id="guest-accuracy-game" value={seasonId} onChange={setSeasonId} seasons={seasons} />
      </div>

      {sources.sourceErrors.map((e) => (
        <GlassPanel key={e.source} role="alert" className="flex flex-col gap-1 text-sm">
          <div className="font-semibold">{e.title}</div>
          <div className="text-[var(--muted-foreground)]">
            {e.failure.code}: {e.failure.message}. The numbers below may be incomplete.
          </div>
        </GlassPanel>
      ))}

      {!sources.loaded ? <div className="glass-card h-40 animate-pulse" /> : <GuestLeaderboard rows={rows} />}
    </div>
  );
}
