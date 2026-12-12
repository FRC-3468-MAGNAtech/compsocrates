"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, Target } from "lucide-react";
import Link from "@/components/program/link";
import { GameSelect } from "@/components/scout-stats/game-select";
import { GuestLeaderboard } from "@/components/scout-stats/guest-leaderboard";
import { OutreachEditor, OutreachFilter, windowRange } from "@/components/scout-stats/outreach-windows";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/lib/auth";
import { useForms } from "@/lib/forms/forms-context";
import { useProgram } from "@/lib/program/context";
import { guestLeaderboard } from "@/lib/scout-stats/guests";
import { sessionsInWindow } from "@/lib/scout-stats/outreach";
import { useOutreachSettings } from "@/lib/scout-stats/use-outreach";
import { useScoutStatsSources } from "@/lib/scout-stats/use-scout-stats";
import { usePageAccess } from "@/lib/page-access/store";

type GuestMode = "trial" | "competitive";

const SCOUT_ACCURACY_PAGE_ID = "scout-accuracy";
const SCOUT_ACCURACY_PATH = "/scout-accuracy";

/**
 * T-048: Guest Scout Accuracy, the one accuracy page a guest account opens. The filter is forced: only practice sessions written by guest accounts, grouped by the name each visitor typed;
 * no role filter, no personal mode. It reads the same practice-session and roster readers as Scout Accuracy (nothing new is read). One page for both programs.
 */
export default function GuestScoutAccuracyPage() {
  const { profile } = useAuth();
  const pageAccess = usePageAccess();
  const teamId = profile?.teamId ?? null;
  const [mode, setMode] = useState<GuestMode>("trial");
  const { seasons, defaultSeasonId } = useForms();
  const [seasonId, setSeasonId] = useState<string>(defaultSeasonId);
  const sources = useScoutStatsSources(teamId, "only");
  // T-048: outreach events (admin-defined windows) limit the table to one event's days. A failed read leaves every date showing, and says so.
  const program = useProgram();
  const outreach = useOutreachSettings(!!teamId);
  const [windowId, setWindowId] = useState("");
  const [manage, setManage] = useState(false);
  const chosen = outreach.settings.windows.find((w) => w.id === windowId) ?? null;
  const rows = useMemo(
    () => guestLeaderboard(chosen ? sessionsInWindow(sources.sessions, chosen) : sources.sessions, { mode, seasonId: seasonId || null }),
    [sources.sessions, mode, seasonId, chosen]
  );

  return (
    <div className="flex flex-col gap-6">
      <GlassPanel strong className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: "rgba(var(--glow), 0.16)" }}>
          <Target className="h-5 w-5" style={{ color: "var(--color-primary)" }} />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold">Guest Scout Accuracy</h1>
          <p className="text-sm text-[var(--muted-foreground)]">How guests did in practice. Each name is one person: two guests who type the same name are counted together.</p>
        </div>
        {/* T-206: the way back to Scout Accuracy, for whoever can open it (a guest account cannot, and has no link). */}
        {pageAccess.can(SCOUT_ACCURACY_PAGE_ID) && (
          <Link href={SCOUT_ACCURACY_PATH} className="glass-pill inline-flex min-h-11 shrink-0 items-center gap-1.5 px-4 text-sm font-medium" data-testid="scout-accuracy-back">
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Scout Accuracy
          </Link>
        )}
      </GlassPanel>

      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={mode} onValueChange={(v) => setMode(v as GuestMode)}>
          <TabsList aria-label="Practice mode">
            <TabsTrigger value="trial">Trial Mode</TabsTrigger>
            <TabsTrigger value="competitive">Competitive Mode</TabsTrigger>
          </TabsList>
        </Tabs>
        <GameSelect id="guest-accuracy-game" value={seasonId} onChange={setSeasonId} seasons={seasons} />
        {outreach.settings.windows.length > 0 && <OutreachFilter windows={outreach.settings.windows} value={chosen ? chosen.id : ""} onChange={setWindowId} />}
      </div>
      {outreach.status === "error" && (
        <p role="status" className="text-xs text-[var(--muted-foreground)]" data-testid="outreach-load-error">
          The outreach events could not be loaded, so every date is shown. {outreach.error}
        </p>
      )}
      {chosen && (
        <p className="text-xs text-[var(--muted-foreground)]" data-testid="outreach-chosen">
          Showing sessions finished {windowRange(chosen)}.
        </p>
      )}

      {sources.sourceErrors.map((e) => (
        <GlassPanel key={e.source} role="alert" className="flex flex-col gap-1 text-sm">
          <div className="font-semibold">{e.title}</div>
          <div className="text-[var(--muted-foreground)]">
            {e.failure.code}: {e.failure.message}. The numbers below may be incomplete.
          </div>
        </GlassPanel>
      ))}

      {!sources.loaded ? <div className="glass-card h-40 animate-pulse" /> : <GuestLeaderboard rows={rows} />}

      {outreach.canEdit && (
        <div className="flex flex-col gap-3">
          <Button variant="outline" className="min-h-11 self-start" aria-expanded={manage} onClick={() => setManage((m) => !m)} data-testid="outreach-manage">
            {manage ? "Hide outreach events" : "Manage outreach events"}
          </Button>
          {manage && <OutreachEditor key={outreach.settings.version} program={program} settings={outreach.settings} onSaved={outreach.adopt} onReload={outreach.reload} />}
        </div>
      )}
    </div>
  );
}
