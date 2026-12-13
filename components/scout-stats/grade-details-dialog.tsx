"use client";

import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { getPercentColor } from "@/lib/accuracy/engine";
import type { ScoutGrade } from "@/lib/scout-stats/grade-estimate";
import { cn } from "@/lib/utils";

const pct = (n: number | null) => (n === null ? "?" : `${Math.round(n)}%`);

/** T-377: a scout's grade, opened from the Grade table: the figures, each criterion's points and reason, every form with its accuracy, and the re-scouts. */
export function GradeDetailsDialog({ grade, eventName, onOpenChange }: { grade: ScoutGrade | null; eventName: string; onOpenChange: (open: boolean) => void }) {
  const d = grade?.details ?? null;
  return (
    <Dialog open={grade !== null} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(95vw,640px)] max-h-[85vh] overflow-y-auto" data-testid="grade-details">
        {grade && (
          <>
            <DialogTitle>{grade.name}</DialogTitle>
            <DialogDescription>Estimated grade for {eventName}.</DialogDescription>

            {grade.grade === null || !d ? (
              <p className="mt-4 text-sm text-[var(--muted-foreground)]">Not graded: no forms at this event.</p>
            ) : (
              <>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Stat label="Grade" value={`${grade.grade} / 100`} accentClass={getPercentColor(grade.grade)} />
                  <Stat label="Forms (team median)" value={`${d.forms} (${Math.round(d.teamMedian * 10) / 10})`} />
                  <Stat label="Avg accuracy" value={pct(d.averageAccuracy)} accentClass={d.averageAccuracy !== null ? getPercentColor(d.averageAccuracy) : undefined} />
                  <Stat label="Entries at 75%+" value={pct(d.highShare)} />
                  <Stat label="Adjusted" value={pct(d.adjusted)} accentClass={d.adjusted !== null ? getPercentColor(d.adjusted) : undefined} />
                  <Stat label="Real Event estimate" value={pct(d.estimate)} accentClass={d.estimate !== null ? getPercentColor(d.estimate) : undefined} />
                  <Stat label="Earlier accuracy" value={d.growth.earlier ? pct(d.growth.earlier.value) : "none"} />
                  <Stat label="Re-scouted robots" value={String(d.rescouts.length)} />
                </div>

                <section className="mt-5 flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">How the grade adds up</h3>
                  {grade.criteria.map((c) => (
                    <div key={c.id} className="glass-card flex flex-col gap-1 p-3 text-sm">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{c.label}</span>
                        {c.state === "no-data" && <Badge variant="glass">No data</Badge>}
                        <span className="ml-auto font-semibold tabular-nums">
                          {c.points} / {c.max}
                        </span>
                      </div>
                      <p className="text-[var(--muted-foreground)]">{c.reason}</p>
                    </div>
                  ))}
                </section>

                <section className="mt-5 flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Forms at this event</h3>
                  <p className="text-xs text-[var(--muted-foreground)]">The alliance accuracy of each form. Left-out matches and forms without a scored alliance do not count toward the accuracy criteria.</p>
                  <div className="flex flex-col gap-1.5">
                    {d.entries.map((e) => (
                      <div key={e.id} className={cn("glass-card flex items-center gap-2 p-2 text-xs", !e.counted && "opacity-60")}>
                        <Badge variant="glass" className="font-mono">
                          {e.matchLabel}
                        </Badge>
                        <span>Team {e.teamNumber}</span>
                        {e.leftOut && <Badge variant="glass">Left out</Badge>}
                        {!e.leftOut && !e.counted && <span className="text-[var(--muted-foreground)]">not counted</span>}
                        <span className={cn("ml-auto font-semibold tabular-nums", e.leftOut && "line-through", e.accuracy !== null && !e.leftOut ? getPercentColor(e.accuracy) : "text-[var(--muted-foreground)]")}>
                          {pct(e.accuracy)}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="mt-5 flex flex-col gap-2">
                  <h3 className="text-sm font-semibold">Re-scouts</h3>
                  {d.rescouts.length === 0 ? (
                    <p className="text-sm text-[var(--muted-foreground)]">No robot of this scout was re-scouted at this event.</p>
                  ) : (
                    d.rescouts.map((r) => (
                      <div key={`${r.matchLabel}-${r.teamNumber}`} className="glass-card flex items-center gap-2 p-2 text-xs">
                        <Badge variant="glass" className="font-mono">
                          {r.matchLabel}
                        </Badge>
                        <span>Team {r.teamNumber}</span>
                        <span className="ml-auto tabular-nums">
                          {r.differencePercent}% different ({Math.round(r.similarity)}% similar)
                        </span>
                      </div>
                    ))
                  )}
                  <p className="text-xs text-[var(--muted-foreground)]">
                    Accuracy Verification: {d.verification.passed} passed, {d.verification.failed} failed
                    {d.verification.lessAccurate > 0 ? `, ${d.verification.lessAccurate} not confirmed (re-scout less accurate)` : ""}
                    {d.verification.notCompared > 0 ? `, ${d.verification.notCompared} not confirmed (scores not compared)` : ""}.
                  </p>
                </section>
              </>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Stat({ label, value, accentClass }: { label: string; value: string; accentClass?: string }) {
  return (
    <div className="glass-card flex flex-col gap-1 p-3">
      <span className="text-[11px] text-[var(--muted-foreground)]">{label}</span>
      <span className={cn("text-lg font-semibold", accentClass)}>{value}</span>
    </div>
  );
}
