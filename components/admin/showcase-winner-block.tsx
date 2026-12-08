"use client";

import { useMemo, useState } from "react";
import { Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api-client";
import { showcaseLeaders, type ShowcaseSettings } from "@/lib/achievements/showcase";
import { clearShowcaseWinner, recordShowcaseWinner, useBestScoutSeason, useShowcaseCandidates, useShowcaseRecords } from "@/lib/achievements/use-achievements";
import { useProgram } from "@/lib/program/context";
import { useScoutStatsSources } from "@/lib/scout-stats/use-scout-stats";
import { useOfferedTeamRescouts } from "@/lib/analytics/team-rescouts";

/**
 * T-046: record the season's Best Scout winner (team admins only; the Admin Panel shows this to people who can edit the settings). The standing is worked out here in the browser
 * from the same team data the Achievements page uses, so it is loaded only after an admin asks for it (it costs the same reads as opening the page). Only the top scout (or the
 * tied scouts) is shown, never the other scouts' scores; the admin chooses who to record. Recording again replaces the game's winner; the title shows on that person's Achievements page.
 */
export function ShowcaseWinnerBlock({ settings, teamId }: { settings: ShowcaseSettings; teamId: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-2 border-t border-white/10 pt-4" data-testid="showcase-winner">
      <h3 className="text-sm font-semibold">Season winner</h3>
      <p className="max-w-xl text-xs text-[var(--muted-foreground)]">
        At the end of a game&apos;s season, record who won Best Scout. The record is kept after the season; the winner sees the title on their Achievements page. Saved settings are used, so save any changes first.
      </p>
      {!open ? (
        <Button variant="outline" className="min-h-11 self-start" onClick={() => setOpen(true)} data-testid="showcase-winner-open">
          Show the current leader
        </Button>
      ) : (
        <WinnerBody settings={settings} teamId={teamId} />
      )}
    </div>
  );
}

function WinnerBody({ settings, teamId }: { settings: ShowcaseSettings; teamId: string | null }) {
  const program = useProgram();
  const { seasonId, name: game } = useBestScoutSeason();
  // T-215: a failed re-scout's alliance leaves the scouts' accuracy here too, as on Scout Accuracy.
  const rescouts = useOfferedTeamRescouts(teamId);
  const sources = useScoutStatsSources(teamId, "include", rescouts);
  const candidates = useShowcaseCandidates(sources, !!teamId, settings.relatedGames);
  const { records, settled, error: recordsError, reload } = useShowcaseRecords(!!teamId, seasonId);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const leaders = useMemo(() => {
    if (!candidates || !settled) return undefined;
    return showcaseLeaders(sources.members.map((m) => ({ uid: m.uid, primaryRole: m.primaryRole })), candidates, settings, records.recommended);
  }, [candidates, sources.members, settled, settings, records.recommended]);

  const nameOf = (uid: string) => sources.members.find((m) => m.uid === uid)?.name || "Former member";
  const recorded = records.winners.find((w) => w.seasonId === seasonId) ?? null;
  const sourceError = sources.sourceErrors[0] ?? null;

  const run = async (action: () => Promise<void>, ok: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      reload();
      setMessage({ kind: "ok", text: ok });
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof ApiError || err instanceof Error ? err.message : "Couldn't save." });
    } finally {
      setBusy(false);
    }
  };

  if (sourceError) return <p role="alert" className="text-sm text-red-400">{`${sourceError.title}. Check your connection and reload the page.`}</p>;
  if (!sources.loaded || !settled) return <p className="text-sm text-[var(--muted-foreground)]">Loading the standings…</p>;

  return (
    <div className="flex flex-col gap-3 text-sm" data-testid="showcase-winner-body">
      <p>
        <span className="text-[var(--muted-foreground)]">Game: </span>
        {game}
      </p>
      {recordsError && (
        <p role="status" className="text-xs text-amber-300">
          The recommendations could not be loaded, so the standing below has no recommendation points. {recordsError}
        </p>
      )}
      {recorded ? (
        <div className="flex flex-wrap items-center gap-3" data-testid="showcase-winner-recorded">
          <Trophy className="h-5 w-5 text-[var(--color-primary)]" aria-hidden />
          <span>
            Recorded winner: <span className="font-medium">{nameOf(recorded.uid)}</span>
          </span>
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={() => void run(() => clearShowcaseWinner(program, seasonId), "Cleared.")} data-testid="showcase-winner-clear">
            Clear
          </Button>
        </div>
      ) : (
        <p className="text-[var(--muted-foreground)]">No winner is recorded for this season yet.</p>
      )}
      {leaders === null || leaders === undefined ? (
        <p className="text-[var(--muted-foreground)]" data-testid="showcase-winner-none">
          Nobody is ranked yet: a scout needs {settings.minSessions} completed practice sessions this season.
        </p>
      ) : (
        <div className="flex flex-col gap-2" data-testid="showcase-winner-leaders">
          <p>
            {leaders.uids.length === 1 ? "Current leader" : `Tied for the lead (${leaders.uids.length})`}, score {leaders.score}:
          </p>
          <ul className="flex flex-wrap gap-2">
            {leaders.uids.map((uid) => (
              <li key={uid}>
                <Button
                  variant="outline"
                  className="min-h-11"
                  disabled={busy || recorded?.uid === uid}
                  onClick={() => void run(() => recordShowcaseWinner(program, seasonId, uid, leaders.score), "Recorded.")}
                  data-testid={`showcase-winner-record-${uid}`}
                >
                  {recorded?.uid === uid ? `${nameOf(uid)} (recorded)` : `Record ${nameOf(uid)} as Best Scout`}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {message && (
        <p role={message.kind === "error" ? "alert" : "status"} className={message.kind === "error" ? "text-sm text-red-400" : "text-sm text-emerald-400"} data-testid="showcase-winner-message">
          {message.text}
        </p>
      )}
    </div>
  );
}
