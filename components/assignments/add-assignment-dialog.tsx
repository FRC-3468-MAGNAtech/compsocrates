"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { slotLabel } from "@/config/alliance";
import { personName } from "@/lib/people/display-name";
import type { MatchType } from "@/lib/events/types";
import type { TeamMember } from "@/lib/team-members";
import { manualAssignmentProblem, suggestedSlot, type ManualAssignmentInput } from "@/lib/scheduler/manual";
import { SLOT_IDS, type MatchInput, type ScheduleSlot, type SlotId } from "@/lib/scheduler/types";

const MATCH_TYPES: { value: MatchType; label: string }[] = [
  { value: "Practice", label: "Practice" },
  { value: "Qualification", label: "Qualification" },
  { value: "Playoff", label: "Finals" },
];

const digits = (raw: string): number | null => {
  const n = Number(raw.replace(/[^\d]/g, ""));
  return Number.isInteger(n) && n > 0 ? n : null;
};

/**
 * T-333: add one match assignment by hand (as the old CS's "Add assignment" dialog): the match type and number, the team number, the scout
 * and the position. Works for a match the schedule does not have (the schedule cannot be reached, or is only partly known): when the
 * schedule does have the match, its teams are offered and the team's own position is chosen for you.
 */
export function AddAssignmentDialog({
  open,
  onOpenChange,
  members,
  attendingUids,
  scheduled,
  slots,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  members: readonly TeamMember[];
  /** Attending members are listed first. */
  attendingUids: readonly string[];
  /** The schedule's matches as far as they could be loaded (may be empty). */
  scheduled: readonly MatchInput[];
  /** The slots on screen (the draft or the published schedule), for the first free position. */
  slots: readonly ScheduleSlot[];
  onSave: (input: ManualAssignmentInput) => Promise<void>;
}) {
  const [matchType, setMatchType] = useState<MatchType>("Qualification");
  const [matchText, setMatchText] = useState("");
  const [teamText, setTeamText] = useState("");
  const [scoutUid, setScoutUid] = useState<string>("");
  const [slotPick, setSlotPick] = useState<SlotId | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const matchNumber = digits(matchText);
  const teamNumber = digits(teamText);
  const known = matchNumber ? (scheduled.find((m) => m.matchType === matchType && m.matchNumber === matchNumber) ?? null) : null;
  const knownTeams = known ? [...(known.red ?? []), ...(known.blue ?? [])] : [];
  const schedule = known ? { red: known.red ?? [], blue: known.blue ?? [] } : null;
  // the position follows the team until it is picked by hand
  const slot: SlotId = slotPick ?? suggestedSlot(slots, matchType, matchNumber ?? 0, teamNumber, schedule);
  const ordered = [...members].sort((a, b) => Number(attendingUids.includes(b.uid)) - Number(attendingUids.includes(a.uid)) || a.name.localeCompare(b.name));

  const reset = () => {
    setMatchText("");
    setTeamText("");
    setScoutUid("");
    setSlotPick(null);
    setError(null);
  };

  const save = async () => {
    const problem = manualAssignmentProblem({ matchNumber, teamNumber, scoutUid: scoutUid || null });
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({ matchType, matchNumber: matchNumber!, teamNumber: teamNumber!, scoutUid, slot });
      // keep the match type and scout for the next one: several are usually added in a row
      setTeamText("");
      setSlotPick(null);
      setMatchText("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the assignment.");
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
      <DialogContent className="max-h-[85dvh] w-[min(95vw,520px)] overflow-y-auto">
        <DialogTitle>Add assignment</DialogTitle>
        <DialogDescription>For a match the schedule doesn&apos;t show yet: type the match and team number. It is saved and shown to the scout straight away (with an unpublished draft open, it goes into the draft).</DialogDescription>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="manual-match-type">Match type</Label>
            <Select value={matchType} onValueChange={(v) => { setMatchType(v as MatchType); setSlotPick(null); }}>
              <SelectTrigger id="manual-match-type">
                <SelectValue>{MATCH_TYPES.find((t) => t.value === matchType)?.label}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {MATCH_TYPES.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="manual-match-number">Match number</Label>
            <Input id="manual-match-number" inputMode="numeric" value={matchText} onChange={(e) => { setMatchText(e.target.value); setSlotPick(null); }} placeholder="e.g. 12" data-testid="manual-match-number" />
          </div>
          <div className="col-span-2">
            <Label htmlFor="manual-team-number">Team number</Label>
            <Input id="manual-team-number" inputMode="numeric" value={teamText} onChange={(e) => { setTeamText(e.target.value); setSlotPick(null); }} placeholder="e.g. 3468" data-testid="manual-team-number" />
            {knownTeams.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Teams in this match">
                {knownTeams.map((t) => (
                  <Button key={t} type="button" size="sm" variant={t === teamNumber ? "primary" : "glass"} className="min-h-11" onClick={() => { setTeamText(String(t)); setSlotPick(null); }}>
                    {t}
                  </Button>
                ))}
              </div>
            )}
            {matchNumber && !known && <p className="mt-1 text-xs text-[var(--muted-foreground)]">This match isn&apos;t in the schedule; the team number you type is used as is.</p>}
          </div>
          <div>
            <Label htmlFor="manual-scout">Scout</Label>
            <Select value={scoutUid} onValueChange={setScoutUid}>
              <SelectTrigger id="manual-scout" data-testid="manual-scout">
                <SelectValue placeholder="Choose a scout">{scoutUid ? personName(scoutUid, members) : undefined}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {ordered.map((m) => (
                  <SelectItem key={m.uid} value={m.uid}>
                    {m.name}
                    {attendingUids.includes(m.uid) ? "" : " (not attending)"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="manual-slot">Position</Label>
            <Select value={slot} onValueChange={(v) => setSlotPick(v as SlotId)}>
              <SelectTrigger id="manual-slot">
                <SelectValue>{slotLabel(slot)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {SLOT_IDS.map((id) => (
                  <SelectItem key={id} value={id}>
                    {slotLabel(id)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-3 text-sm font-medium text-red-300">
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Done
          </Button>
          <Button onClick={() => void save()} disabled={saving} data-testid="manual-save">
            {saving ? "Saving…" : "Add assignment"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
