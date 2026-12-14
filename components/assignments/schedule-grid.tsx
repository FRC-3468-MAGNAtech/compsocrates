"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { compareByLevel, finalsMatchNumbers, levelMatchLabel } from "@/lib/scout-status/categories";
import type { MatchType } from "@/lib/events/types";
import { allianceSlots, slotIndex, slotLabel } from "@/config/alliance";
import { useProgramConfig } from "@/lib/program/context";
import type { ScheduleResult, SlotId } from "@/lib/scheduler/types";
import type { TeamMember } from "@/lib/team-members";
import { personName, shownName } from "@/lib/people/display-name";

/**
 * The grid's columns: Red 1..n then Blue 1..n, where n is the widest alliance in the schedule itself
 * (a stored 2-slot schedule keeps its 4 columns even when the event is configured for 3), or the
 * active program's alliance size (3 or 2) while there are no slots yet.
 */
export function slotColumns(slots: ScheduleResult["slots"], allianceSize: number): SlotId[] {
  const widest = slots.reduce((max, s) => Math.max(max, slotIndex(s.slot) + 1), 0);
  return allianceSlots(widest || allianceSize) as SlotId[];
}

function nameFor(members: TeamMember[], uid: string | null): string {
  if (!uid) return "—";
  return personName(uid, members);
}

/**
 * Matches as rows, Red 1..n / Blue 1..n as columns (n = the alliance size), scout names in cells,
 * per-scout totals at the bottom. Editable (click a cell to swap) when
 * `onSwap` is given — omitted for the read-only view non-admins see and
 * for an unpublished draft (only takes `slots`/`counts`/`fair`/`warning`,
 * so it works for both a full `AssignmentVersion` and a bare
 * `ScheduleResult` before it's ever been wrapped into one).
 */
export function ScheduleGrid({
  version,
  members,
  onSwap,
  onEditMatch,
  finals: eventFinals,
}: {
  version: ScheduleResult;
  members: TeamMember[];
  /** The playoff match numbers of the final series (`finalsMatchNumbers` over the event's playoffs); without them, the highest-numbered playoff match. */
  finals?: ReadonlySet<number>;
  onSwap?: (matchType: string, matchNumber: number, slot: SlotId, newScoutUid: string | null) => void;
  /** T-406: the match label opens the whole match for editing (teams, scouts, roles). Given only in Edit assignments. */
  onEditMatch?: (matchType: MatchType, matchNumber: number, label: string) => void;
}) {
  const [editing, setEditing] = useState<{ matchType: string; matchNumber: number; slot: SlotId } | null>(null);

  const matchKeys = [...new Map(version.slots.map((s) => [`${s.matchType}-${s.matchNumber}`, { matchType: s.matchType as MatchType, matchNumber: s.matchNumber }])).values()];
  // T-358, T-359: by level (P, Q, SF, F), then number; the bracket's matches are SF and only the final series is F
  const finals = eventFinals && eventFinals.size > 0 ? eventFinals : finalsMatchNumbers(matchKeys);
  matchKeys.sort(compareByLevel(finals));

  const columns = slotColumns(version.slots, useProgramConfig().event.allianceSize);

  const cell = (matchType: string, matchNumber: number, slot: SlotId) =>
    version.slots.find((s) => s.matchType === matchType && s.matchNumber === matchNumber && s.slot === slot) ?? null;

  return (
    <div className="flex flex-col gap-4">
      <Table>
        <THead>
          <TR>
            <TH>Match</TH>
            {columns.map((slot) => (
              <TH key={slot}>{slotLabel(slot)}</TH>
            ))}
          </TR>
        </THead>
        <TBody>
          {matchKeys.map(({ matchType, matchNumber }) => (
            <TR key={`${matchType}-${matchNumber}`}>
              <TD className="font-mono text-sm">
                {onEditMatch ? (
                  <button
                    type="button"
                    onClick={() => onEditMatch(matchType, matchNumber, levelMatchLabel({ matchType, matchNumber }, finals))}
                    aria-label={`Edit ${levelMatchLabel({ matchType, matchNumber }, finals)}: teams, scouts and roles`}
                    data-testid="edit-match"
                    className="flex min-h-9 items-center gap-1.5 rounded-lg border border-dashed border-[var(--glass-border)] px-2 hover:border-[var(--color-primary)] pointer-coarse:min-h-11"
                  >
                    {levelMatchLabel({ matchType, matchNumber }, finals)}
                    <Pencil className="h-3 w-3 text-[var(--muted-foreground)]" aria-hidden />
                  </button>
                ) : (
                  levelMatchLabel({ matchType, matchNumber }, finals)
                )}
              </TD>
              {columns.map((slot) => {
                const slotData = cell(matchType, matchNumber, slot);
                const isEditing =
                  editing?.matchType === matchType && editing.matchNumber === matchNumber && editing.slot === slot;
                if (!slotData) return <TD key={slot}>—</TD>;
                if (isEditing && onSwap) {
                  return (
                    <TD key={slot}>
                      <Select
                        value={slotData.scoutUid ?? "none"}
                        onValueChange={(v) => {
                          onSwap(matchType, matchNumber, slot, v === "none" ? null : v);
                          setEditing(null);
                        }}
                      >
                        <SelectTrigger className="h-8 w-36 text-xs">
                          <SelectValue>{nameFor(members, slotData.scoutUid)}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">Unassigned</SelectItem>
                          {members.map((m) => (
                            <SelectItem key={m.uid} value={m.uid}>
                              {shownName(m)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TD>
                  );
                }
                return (
                  <TD key={slot}>
                    <button
                      type="button"
                      disabled={!onSwap}
                      onClick={() => setEditing({ matchType, matchNumber, slot })}
                      aria-label={onSwap ? `Change who scouts team ${slotData.teamNumber} in ${levelMatchLabel({ matchType: matchType as MatchType, matchNumber }, finals)}` : undefined}
                      className={onSwap ? "min-h-9 rounded-lg border border-dashed border-[var(--glass-border)] px-2 hover:border-[var(--color-primary)] pointer-coarse:min-h-11" : undefined}
                    >
                      {nameFor(members, slotData.scoutUid)}
                    </button>
                    <span className="ml-1.5 text-[10px] text-[var(--muted-foreground)]">#{slotData.teamNumber}</span>
                  </TD>
                );
              })}
            </TR>
          ))}
        </TBody>
      </Table>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">Totals</span>
        {Object.entries(version.counts).map(([uid, count]) => (
          <Badge key={uid} variant="glass" className="text-xs">
            {nameFor(members, uid)}: {count}
          </Badge>
        ))}
      </div>

      {!version.fair && version.warning && <p className="text-sm text-amber-400">{version.warning}</p>}
    </div>
  );
}
