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

const percent = (n: number | null): string => (n === null ? "-" : `${n}%`);

const VERDICT_BADGE: Partial<Record<RescoutVerdict["status"], { label: string; variant: "success" | "warning" | "outline" }>> = {
  passed: { label: "Verified", variant: "success" },
  failed: { label: "Not verified", variant: "warning" },
  unconfirmed: { label: "Not confirmed", variant: "outline" },
};

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-[var(--glass-border)] p-3">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value}</p>
      {hint && <p className="text-xs text-[var(--muted-foreground)]">{hint}</p>}
    </div>
  );
}

/**
 * T-254: what a finished re-scout shows at once: its accuracy against the official score and, for a practice session's re-scout, the similarity check against that
 * session (the same verdict as Accuracy Verification), robot by robot, with a link to the field-by-field breakdown. A practice re-scout reads the verified session's
 * entries once (one entry per robot); a real-event re-scout reads nothing here (its live entries would need the whole event), so its check stays on Accuracy Verification.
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

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Re-scout accuracy" value={percent(result.rescoutAccuracy)} hint="Against the official alliance score" />
        <Stat label={sessionId ? "Session accuracy" : "Live accuracy"} value={percent(target.originalAccuracy)} hint={sessionId ? "The practice session you verified" : "The live scouting you verified"} />
        {sessionId && <Stat label="Similarity" value={loading ? "…" : percent(verdict?.similarity ?? null)} hint={verdict?.required != null ? `Needed ${verdict.required}%` : "Robot scores against the session's"} />}
      </div>

      {failure && <LoadError failure={failure} />}
      {loading && (
        <div aria-busy="true" aria-label="Loading the similarity check">
          <Shimmer className="h-24" />
        </div>
      )}

      {showRobots && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[26rem] text-sm">
            <caption className="sr-only">Robot by robot similarity</caption>
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                <th scope="col" className="px-3 py-2 font-medium">Robot</th>
                <th scope="col" className="px-3 py-2 font-medium">Original scout</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Their score</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Your score</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Similarity</th>
              </tr>
            </thead>
            <tbody>
              {verdict.robots.map((r) => (
                <tr key={r.teamNumber} className="border-t border-[var(--glass-border)]">
                  <th scope="row" className="px-3 py-2 text-left font-normal tabular-nums">Team {r.teamNumber}</th>
                  <td className="px-3 py-2">{r.scoutName || "Unknown"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.score ?? "-"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.rescoutScore ?? "-"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{percent(r.similarity)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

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
