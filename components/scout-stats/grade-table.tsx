"use client";

import { Fragment, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { getPercentColor } from "@/lib/accuracy/engine";
import { GRADE_CRITERIA, GRADE_PASS, type ScoutGrade } from "@/lib/scout-stats/grade-estimate";
import { cn } from "@/lib/utils";

/**
 * T-377: Scout Accuracy > Real Event with Grade on. The accuracy columns give way to the estimated grade and one column per criterion; a scout's row opens the
 * reasons, one line per criterion.
 */
export function GradeTable({ grades }: { grades: ScoutGrade[] }) {
  const [open, setOpen] = useState<string | null>(null);

  if (grades.length === 0) {
    return <p className="glass-card p-6 text-center text-sm text-[var(--muted-foreground)]">No scouts match the current filters.</p>;
  }

  return (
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
        </TR>
      </THead>
      <TBody>
        {grades.map((g) => {
          const expanded = open === g.uid;
          return (
            <Fragment key={g.uid}>
              <TR>
                <TD>
                  <button
                    type="button"
                    onClick={() => setOpen(expanded ? null : g.uid)}
                    aria-expanded={expanded}
                    disabled={g.grade === null}
                    className="flex min-h-11 items-center gap-2.5 text-left disabled:cursor-default"
                  >
                    {g.grade !== null &&
                      (expanded ? <ChevronDown className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" /> : <ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />)}
                    <Avatar name={g.name} size="sm" />
                    <span className="font-medium">{g.name}</span>
                  </button>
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
              </TR>
              {expanded && (
                <TR className="hover:bg-transparent">
                  <TD colSpan={2 + GRADE_CRITERIA.length}>
                    <p className="mb-2 text-sm font-medium">
                      {g.points} points + {GRADE_PASS.allowance} allowance = {g.grade}
                      {g.points !== null && g.points + GRADE_PASS.allowance > 100 ? " (capped at 100)" : ""}
                    </p>
                    <ul className="flex flex-col gap-1.5 text-sm" data-testid="grade-reasons">
                      {g.criteria.map((c) => (
                        <li key={c.id}>
                          <span className="font-medium">
                            {c.label}: {c.points} of {c.max}.
                          </span>{" "}
                          <span className="text-[var(--muted-foreground)]">{c.reason}</span>
                        </li>
                      ))}
                    </ul>
                  </TD>
                </TR>
              )}
            </Fragment>
          );
        })}
      </TBody>
    </Table>
  );
}
