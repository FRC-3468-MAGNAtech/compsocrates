"use client";

import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { getPercentColor } from "@/lib/accuracy/engine";
import { GRADE_CRITERIA, type ScoutGrade } from "@/lib/scout-stats/grade-estimate";
import { cn } from "@/lib/utils";
import { GradeDetailsDialog } from "./grade-details-dialog";

/**
 * T-377: Scout Accuracy > Real Event with Grade on. The accuracy columns give way to the estimated grade and one column per criterion; a scout's details
 * (the figures, the reasons, every form's accuracy, the re-scouts) open in a menu like the Scout Accuracy one.
 */
export function GradeTable({ grades, eventName }: { grades: ScoutGrade[]; eventName: string }) {
  const [openUid, setOpenUid] = useState<string | null>(null);
  const open = openUid ? (grades.find((g) => g.uid === openUid) ?? null) : null;

  if (grades.length === 0) {
    return <p className="glass-card p-6 text-center text-sm text-[var(--muted-foreground)]">No scouts match the current filters.</p>;
  }

  return (
    <>
      <Table data-testid="grade-table">
        <THead>
          <TR>
            <TH>Scout</TH>
            <TH>Grade</TH>
            {GRADE_CRITERIA.map((c) => (
              <TH key={c.id} title={c.label} className="whitespace-nowrap">
                {c.short} <span className="normal-case">/{c.points}</span>
              </TH>
            ))}
            <TH />
          </TR>
        </THead>
        <TBody>
          {grades.map((g) => (
            <TR key={g.uid}>
              <TD>
                <div className="flex items-center gap-2.5">
                  <Avatar name={g.name} size="sm" />
                  <span className="font-medium">{g.name}</span>
                </div>
              </TD>
              <TD>
                {g.grade === null ? (
                  <span className="text-xs text-[var(--muted-foreground)]">Not graded (no forms at this event)</span>
                ) : (
                  <span className={cn("text-base font-semibold tabular-nums", getPercentColor(g.grade))}>{g.grade}</span>
                )}
              </TD>
              {GRADE_CRITERIA.map((def) => {
                const c = g.criteria.find((x) => x.id === def.id);
                return (
                  <TD key={def.id} className="tabular-nums">
                    {c ? (
                      <span className={cn(c.state === "partial" ? "text-[var(--foreground)]" : "text-[var(--muted-foreground)]")} title={c.state === "no-data" ? "No data, not counted against" : undefined}>
                        {c.points}
                        {c.state === "no-data" && <span aria-hidden> *</span>}
                      </span>
                    ) : (
                      <span className="text-[var(--muted-foreground)]">-</span>
                    )}
                  </TD>
                );
              })}
              <TD className="text-right">
                {g.grade !== null && (
                  <Button variant="ghost" size="sm" onClick={() => setOpenUid(g.uid)}>
                    View Details
                  </Button>
                )}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <GradeDetailsDialog grade={open} eventName={eventName} onOpenChange={(o) => !o && setOpenUid(null)} />
    </>
  );
}
