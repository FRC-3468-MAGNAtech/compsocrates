"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { slotAlliance, slotLabel } from "@/config/alliance";
import { personName, shownName } from "@/lib/people/display-name";
import type { MatchType } from "@/lib/events/types";
import type { TeamMember } from "@/lib/team-members";
import { manualMatchProblem, manualRowsFor, withRowEdits, type ManualMatchInput, type ManualRow, type ManualRowEdits } from "@/lib/scheduler/manual";
import type { MatchInput, ScheduleSlot, SlotId } from "@/lib/scheduler/types";
import { cn } from "@/lib/utils";
import { keepPlayedTypes } from "@/lib/events/match-types";
import { useProgramConfig } from "@/lib/program/context";

const MATCH_TYPES: { value: MatchType; label: string }[] = [
  { value: "Practice", label: "Practice" },
  { value: "Qualification", label: "Qualification" },
  { value: "Playoff", label: "Finals" },
];

const NONE = "__none";

const digits = (raw: string): number | null => {
  const n = Number(raw.replace(/[^\d]/g, ""));
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * T-333 / T-334 / T-335 / T-336: set a whole match's assignments by hand (as the old CS allowed): the match type and number, then for each of the
 * program's positions (two per alliance on a two-robot program) the team number, the scout and, for a game that splits alliance objectives, the scout's role. Works for a
 * match the schedule does not have (the schedule cannot be reached, or is only partly known); when the schedule has the match its teams are filled in,
 * and a match already assigned opens with its assignments.
 * T-406 (owner, 2026-12-14): Edit assignments opens the same form on one published match (`editing`): its type and number are fixed, every robot's team,
 * scout and role can change, and Save replaces that match's assignments and closes the form.
 */
export function AddAssignmentDialog({
  open,
  onOpenChange,
  members,
  attendingUids,
  scheduled,
  slots,
  slotIds,
  roles,
  onSave,
  editing,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  members: readonly TeamMember[];
  /** Attending members are listed first. */
  attendingUids: readonly string[];
  /** The schedule's matches as far as they could be loaded (may be empty). */
  scheduled: readonly MatchInput[];
  /** The slots on screen (the draft or the published schedule): a match already assigned opens with them. */
  slots: readonly ScheduleSlot[];
  /** The program's positions, red first (a two-robot program: red1, red2, blue1, blue2). */
  slotIds: readonly SlotId[];
  /** The roles the event's form splits alliance objectives into (empty: no role column). */
  roles: readonly { id: string; label: string }[];
  onSave: (input: ManualMatchInput) => Promise<void>;
  /** T-406: edit this match of the published schedule (`label` as the grid shows it, e.g. "Q12"). Mount with a `key` per match so it opens on it. */
  editing?: { matchType: MatchType; matchNumber: number; label: string };
}) {
  const [matchType, setMatchType] = useState<MatchType>(editing?.matchType ?? "Qualification");
  // T-320: no Practice level for a program that plays no practice matches at events.
  const matchTypes = keepPlayedTypes(MATCH_TYPES, useProgramConfig().event, (t) => t.value);
  const [matchText, setMatchText] = useState(editing ? String(editing.matchNumber) : "");
  // T-346: what was typed, kept across a change of the match type or number (cleared after a save, or when the dialog closes)
  const [edits, setEdits] = useState<ManualRowEdits>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const matchNumber = digits(matchText);
  const known = matchNumber ? (scheduled.find((m) => m.matchType === matchType && m.matchNumber === matchNumber) ?? null) : null;
  const schedule = known ? { red: known.red ?? [], blue: known.blue ?? [] } : null;
  const rows = withRowEdits(manualRowsFor(slots, matchType, matchNumber, schedule, slotIds), edits);
  const setRow = (slot: SlotId, patch: Partial<Omit<ManualRow, "slot">>) => {
    setSaved(null);
    setEdits((all) => ({ ...all, [slot]: { ...all[slot], ...patch } }));
  };
  const ordered = [...members].sort((a, b) => Number(attendingUids.includes(b.uid)) - Number(attendingUids.includes(a.uid)) || a.name.localeCompare(b.name));
  const roleLabel = (id: string | null) => (id ? (roles.find((r) => r.id === id)?.label ?? id) : "Auto");

  const reset = () => {
    setMatchText("");
    setEdits({});
    setError(null);
    setSaved(null);
  };

  const save = async () => {
    const problem = manualMatchProblem({ matchNumber, rows });
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({ matchType, matchNumber: matchNumber!, rows });
      if (editing) {
        onOpenChange(false);
        reset();
        return;
      }
      // ready for the next match: the match type stays, the number and rows clear
      setSaved(`${MATCH_TYPES.find((t) => t.value === matchType)?.label} ${matchNumber} saved.`);
      setMatchText("");
      setEdits({});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the assignments.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) reset();
      }}
    >
      <DialogContent className="max-h-[85dvh] w-[min(95vw,640px)] overflow-y-auto">
        <DialogTitle>{editing ? `Edit ${editing.label}` : "Assign a match"}</DialogTitle>
        <DialogDescription>
          {editing
            ? "Change any robot's team number, scout or role. A robot left with no scout is taken off the schedule. Saved to the published schedule and shown to the scouts straight away."
            : "For a match the schedule doesn't show yet: type the match, then each robot's team number and scout. Saved and shown to the scouts straight away (with an unpublished draft open, it goes into the draft)."}
        </DialogDescription>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="manual-match-type">Match type</Label>
            <Select
              value={matchType}
              disabled={!!editing}
              onValueChange={(v) => {
                setMatchType(v as MatchType);
                setSaved(null);
              }}
            >
              <SelectTrigger id="manual-match-type">
                <SelectValue>{MATCH_TYPES.find((t) => t.value === matchType)?.label}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {matchTypes.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="manual-match-number">Match number</Label>
            <Input
              id="manual-match-number"
              inputMode="numeric"
              readOnly={!!editing}
              value={matchText}
              onChange={(e) => {
                setMatchText(e.target.value);
                setSaved(null);
                setError(null);
              }}
              placeholder="e.g. 12"
              data-testid="manual-match-number"
            />
          </div>
        </div>
        {matchNumber && <p className="mt-1 text-xs text-[var(--muted-foreground)]">{known ? "Teams filled in from the schedule; change any that are wrong." : `This match isn't in the schedule: type each team number${roles.length > 0 ? " and pick each scout's role (the form can't split roles without the schedule)" : ""}.`}</p>}

        <div className="mt-4 flex flex-col gap-2" data-testid="manual-rows">
          {rows.map((r) => {
            const side = slotAlliance(r.slot);
            return (
              <div key={r.slot} className={cn("flex flex-wrap items-end gap-2 rounded-2xl border p-2.5", side === "red" ? "border-red-400/40 bg-red-500/10" : "border-blue-400/40 bg-blue-500/10")} data-slot={r.slot}>
                <div className={cn("w-14 shrink-0 pb-3 text-sm font-semibold", side === "red" ? "text-red-300" : "text-blue-300")}>{slotLabel(r.slot)}</div>
                <div className="w-24 shrink-0">
                  <Label htmlFor={`manual-team-${r.slot}`} className="text-xs">
                    Team
                  </Label>
                  <Input id={`manual-team-${r.slot}`} inputMode="numeric" value={r.teamNumber ?? ""} onChange={(e) => setRow(r.slot, { teamNumber: digits(e.target.value) })} placeholder="#" />
                </div>
                <div className="min-w-40 flex-1">
                  <Label htmlFor={`manual-scout-${r.slot}`} className="text-xs">
                    Scout
                  </Label>
                  <Select value={r.scoutUid ?? NONE} onValueChange={(v) => setRow(r.slot, { scoutUid: v === NONE ? null : v })}>
                    <SelectTrigger id={`manual-scout-${r.slot}`}>
                      <SelectValue>{r.scoutUid ? personName(r.scoutUid, members) : "Nobody"}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>Nobody</SelectItem>
                      {ordered.map((m) => (
                        <SelectItem key={m.uid} value={m.uid}>
                          {shownName(m)}
                          {attendingUids.includes(m.uid) ? "" : " (not attending)"}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {roles.length > 0 && (
                  <div className="w-36 shrink-0">
                    <Label htmlFor={`manual-role-${r.slot}`} className="text-xs">
                      Role
                    </Label>
                    <Select value={r.role ?? NONE} onValueChange={(v) => setRow(r.slot, { role: v === NONE ? null : v })}>
                      <SelectTrigger id={`manual-role-${r.slot}`}>
                        <SelectValue>{roleLabel(r.role)}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE}>Auto</SelectItem>
                        {roles.map((role) => (
                          <SelectItem key={role.id} value={role.id}>
                            {role.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {roles.length > 0 && <p className="mt-2 text-xs text-[var(--muted-foreground)]">Role: what the scout records for the alliance. Auto lets the form split it between the alliance&apos;s two scouts.</p>}

        {error && (
          <p role="alert" className="mt-3 text-sm font-medium text-red-300">
            {error}
          </p>
        )}
        {saved && !error && (
          <p role="status" className="mt-3 text-sm font-medium text-emerald-300">
            {saved}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Done
          </Button>
          <Button onClick={() => void save()} disabled={saving} data-testid="manual-save">
            {saving ? "Saving…" : "Save match"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
