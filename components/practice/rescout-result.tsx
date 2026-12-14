"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import Link from "@/components/program/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Shimmer } from "@/components/ui/shimmer";
import { LoadError } from "@/components/practice/load-error";
import { VerdictNote } from "@/components/analytics/verification-sections";
import { ACCURACY_VERIFICATION_PATH, accuracyCompareHref, rescoutFinishResult, type RescoutTarget } from "@/lib/analytics/rescout-flow";
import type { Rescout } from "@/lib/analytics/rescouts";
import type { RescoutVerdict } from "@/lib/analytics/rescout-verdict";
import { getEntriesForSession, type ScoutEntry } from "@/lib/scout-entries";
import { describeFirestoreError, type FirestoreFailure } from "@/lib/firestore-errors";
import type { ProgramId } from "@/config/programs/types";
import { Stat as Tile } from "@/components/practice/comparison-row";
import { PercentModeToggle } from "@/components/analytics/percent-mode-toggle";
import { percentIn, percentModeName, usePercentMode } from "@/lib/analytics/percent-mode";

const percent = (n: number | null): string => (n === null ? "-" : `${n}%`);

const VERDICT_BADGE: Partial<Record<RescoutVerdict["status"], { label: string; variant: "success" | "warning" | "outline" }>> = {
  passed: { label: "Verified", variant: "success" },
  failed: { label: "Not verified", variant: "warning" },
  unconfirmed: { label: "Not confirmed", variant: "outline" },
};

/**
 * T-254: what a finished re-scout shows at once: its accuracy against the official score and, for a practice session's re-scout, the similarity check against that
 * session (the same verdict as Accuracy Verification), robot by robot, with a link to the field-by-field breakdown. A practice re-scout reads the verified session's
 * entries once (one entry per robot); a real-event re-scout reads nothing here (its live entries would need the whole event), so its check stays on Accuracy Verification.
 * T-387 (owner, 2026-12-14): laid out like the practice result screen: the headline figure, then a Comparison of each robot's Exemplar score (this re-scout) and
 * Scout score (the session's), with each robot's similarity or difference (T-388 toggle).
 */
export function RescoutResult({ target, rows, allianceSize, program }: { target: RescoutTarget; rows: readonly Rescout[]; allianceSize: number; program: ProgramId }) {
  const sessionId = target.originalSessionId;
  const [originals, setOriginals] = useState<ScoutEntry[] | null>(null);
  const [failure, setFailure] = useState<FirestoreFailure | null>(null);

  useEffect(() => {
    if (!sessionId) return;
    let alive = true;
    getEntriesForSession(target.teamId, sessionId, program).then(
      (entries) => {
        if (alive) setOriginals(entries);
      },
      (err: unknown) => {
        if (alive) setFailure(describeFirestoreError("Couldn't load the session this re-scout verifies.", err));
      }
    );
    return () => {
      alive = false;
    };
  }, [target.teamId, sessionId, program]);

  const result = useMemo(() => rescoutFinishResult(target, rows, originals ?? [], allianceSize), [target, rows, originals, allianceSize]);
  const verdict = result.check?.verdict ?? null;
  const badge = verdict ? VERDICT_BADGE[verdict.status] : undefined;
  const loading = !!sessionId && originals === null && !failure;
  const showRobots = verdict !== null && verdict.robots.length > 0;
  const [mode, setMode] = usePercentMode();
  // A robot's similarity is a whole percent; the toggle shows it or 100 less it.
  const shown = (similarity: number | null): string => (similarity === null ? "-" : `${percentIn(mode, 100 - similarity)}%`);
  const total = (pick: (r: { score: number | null; rescoutScore: number | null }) => number | null): number | null => {
    const values = (verdict?.robots ?? []).map(pick).filter((v): v is number => v !== null);
    return values.length ? values.reduce((a, b) => a + b, 0) : null;
  };
  const headline = sessionId ? (loading ? "…" : shown(verdict?.similarity ?? null)) : percent(result.rescoutAccuracy);

  return (
    <GlassPanel className="flex flex-col gap-4" data-testid="rescout-done">
      <div className="flex flex-wrap items-center gap-2">
        <CheckCircle2 className="h-5 w-5 text-emerald-300" aria-hidden />
        <h1 className="text-xl font-semibold tracking-tight">Re-scout submitted</h1>
        {badge && <Badge variant={badge.variant}>{badge.label}</Badge>}
      </div>
      <p className="text-sm text-[var(--muted-foreground)]">
        Your re-scout of the {target.alliance === "blue" ? "blue" : "red"} alliance is saved. It was graded against the official alliance score and counts as a practice session in your practice accuracy.
      </p>

      <GlassPanel strong className="flex flex-col items-center gap-2 py-8 text-center" data-testid="rescout-headline">
        <span className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">{sessionId ? percentModeName(mode) : "Re-scout accuracy"}</span>
        <span className="text-6xl font-bold tabular-nums">{headline}</span>
        <span className="text-xs text-[var(--muted-foreground)]">
          {sessionId
            ? verdict?.required != null
              ? `Robot scores against the session's · ${percentIn(mode, 100 - verdict.required)}% ${mode === "similarity" ? "needed" : "allowed"}`
              : "Robot scores against the session's"
            : "Against the official alliance score"}
        </span>
        {sessionId && <PercentModeToggle mode={mode} onChange={setMode} className="mt-2" />}
      </GlassPanel>

      {failure && <LoadError failure={failure} />}
      {loading && (
        <div aria-busy="true" aria-label="Loading the similarity check">
          <Shimmer className="h-24" />
        </div>
      )}

      {showRobots && (
        <section className="flex flex-col gap-3" aria-labelledby="rescout-comparison">
          <h2 id="rescout-comparison" className="text-sm font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Comparison</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="rescout-robots">
            {verdict.robots.map((r) => (
              <div key={r.teamNumber} className="glass-card flex flex-col gap-2 p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold tabular-nums">Team {r.teamNumber}</span>
                  <span className="text-sm tabular-nums" data-testid="rescout-robot-percent">
                    {shown(r.similarity)} <span className="text-[var(--muted-foreground)]">{mode === "similarity" ? "similar" : "different"}</span>
                  </span>
                </div>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <dt className="text-[11px] text-[var(--muted-foreground)]">Exemplar score</dt>
                    <dd className="text-lg font-semibold tabular-nums">{r.rescoutScore ?? "-"}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] text-[var(--muted-foreground)]">Scout score</dt>
                    <dd className="text-lg font-semibold tabular-nums">{r.score ?? "-"}</dd>
                  </div>
                </dl>
                <span className="text-xs text-[var(--muted-foreground)]">Scouted by {r.scoutName || "Unknown"}</span>
              </div>
            ))}
          </div>
          <div className="my-1 h-px bg-[var(--glass-border)]" />
          <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <Tile label="Exemplar score" value={total((r) => r.rescoutScore) ?? "-"} emphasize />
            <Tile label="Scout score" value={total((r) => r.score) ?? "-"} />
            <Tile label={percentModeName(mode)} value={shown(verdict.similarity)} />
          </div>
        </section>
      )}

      <div className="grid grid-cols-2 gap-3 text-sm">
        <Tile label="Re-scout accuracy" value={percent(result.rescoutAccuracy)} />
        <Tile label={sessionId ? "Session accuracy" : "Live accuracy"} value={percent(target.originalAccuracy)} />
      </div>

      {verdict && !loading && <VerdictNote verdict={verdict} practice={!!sessionId} />}
      {!sessionId && <p className="text-sm text-[var(--muted-foreground)]">The similarity check against the live scouting is on Accuracy Verification.</p>}

      <div className="flex flex-wrap gap-2">
        <Link href={accuracyCompareHref(target)}>
          <Button className="min-h-11">See the field-by-field breakdown</Button>
        </Link>
        <Link href={ACCURACY_VERIFICATION_PATH}>
          <Button variant="glass" className="min-h-11">Back to Accuracy Verification</Button>
        </Link>
      </div>
    </GlassPanel>
  );
}
