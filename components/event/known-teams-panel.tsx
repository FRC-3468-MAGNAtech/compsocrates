"use client";

import { useState } from "react";
import { ChevronDown, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Label, Textarea } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { eventTitle } from "@/lib/events/names";
import type { EventInfo } from "@/lib/events/types";
import { getTeamsForEvent } from "@/lib/events/actions";
import { useEventQuery } from "@/lib/events/use-event-query";
import { MAX_MANUAL_TEAMS, formatTeamNumbers, manualOnlyNumbers, parseTeamNumbers } from "@/lib/manual-event-teams";
import { scopedKey } from "@/lib/program/paths";
import { useProgram } from "@/lib/program/context";
import { setManualEventTeams } from "@/lib/team";
import { useManualEventTeams } from "@/lib/use-manual-event-teams";

type Notice = { kind: "ok" | "error"; text: string };

/**
 * T-041: Active Events > Known teams (admins only). Type the teams you know will attend an event before the events API publishes its team list;
 * they appear in every team picker and team list beside the official teams, and an official entry replaces the typed one once it is published.
 * One component for every program: the write goes through `setManualEventTeams` (lib/team.ts), which hands a namespaced program to its data port.
 */
export function KnownTeamsPanel({ teamId, events }: { teamId: string; events: EventInfo[] }) {
  const program = useProgram();
  const { forEvent } = useManualEventTeams();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ code: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const event = events.find((e) => e.code === chosen) ?? events[0] ?? null;
  const code = event?.code ?? "";
  const stored = forEvent(code);
  const text = draft && draft.code === code ? draft.text : formatTeamNumbers(stored);
  const dirty = draft !== null && draft.code === code && draft.text !== formatTeamNumbers(stored);

  // Same cache key as the team picker and the summary above, so the list is fetched once.
  const officialQuery = useEventQuery(event ? scopedKey(program, `teams:${code}:${event.season}`) : null, () => getTeamsForEvent(code, event?.season, program));
  const officialCount = officialQuery.status === "success" || officialQuery.status === "empty" ? (officialQuery.data?.length ?? 0) : null;

  if (!event) return null;

  const save = async () => {
    const parsed = parseTeamNumbers(text);
    if (parsed.rejected.length > 0) {
      setNotice({ kind: "error", text: `Not a team number: ${parsed.rejected.slice(0, 5).join(", ")}${parsed.rejected.length > 5 ? " …" : ""}. Use whole numbers of 1 to 5 digits.` });
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      await setManualEventTeams(teamId, code, parsed.numbers, program);
      setDraft(null);
      setNotice({
        kind: "ok",
        text: parsed.numbers.length === 0 ? "Cleared the entered teams." : `Saved ${parsed.numbers.length} team${parsed.numbers.length === 1 ? "" : "s"}.${parsed.overLimit ? ` Only the first ${MAX_MANUAL_TEAMS} were kept.` : ""}`,
      });
    } catch (err) {
      console.error("manual team list save failed:", err);
      setNotice({ kind: "error", text: "That didn't save. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  };

  const waiting = officialCount !== null && stored.length > 0 && officialQuery.data ? manualOnlyNumbers(officialQuery.data, stored).length : stored.length;

  return (
    <GlassPanel className="flex flex-col gap-3" data-testid="known-teams">
      {/* T-319: collapsed by default; the heading opens it. */}
      <h2 className="text-base font-semibold">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="known-teams-body"
          className="flex min-h-[2.75rem] w-full items-center gap-2 text-left"
          data-testid="known-teams-toggle"
        >
          <Users className="h-4 w-4 text-[var(--muted-foreground)]" aria-hidden />
          Known teams
          {stored.length > 0 && <span className="text-sm font-normal text-[var(--muted-foreground)]">({stored.length} entered)</span>}
          <ChevronDown className={cn("ml-auto h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden />
        </button>
      </h2>
      {open && (
      <div id="known-teams-body" className="flex flex-col gap-3">
      <p className="text-sm text-[var(--muted-foreground)]">
        Type the teams you know will attend an event before its team list is published. They show up in every team picker and list beside the official teams; once an official entry exists it replaces the typed one.
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        {events.length > 1 && (
          <div className="sm:w-72">
            <Label htmlFor="known-teams-event">Event</Label>
            <Select
              value={code}
              onValueChange={(v) => {
                setChosen(v);
                setNotice(null);
              }}
            >
              <SelectTrigger id="known-teams-event">
                <SelectValue>{eventTitle(event)}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {events.map((e) => (
                  <SelectItem key={e.code} value={e.code}>
                    {eventTitle(e)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <p className="text-xs text-[var(--muted-foreground)]" aria-live="polite">
          {officialCount === null ? "Checking the official list…" : `The events API lists ${officialCount} team${officialCount === 1 ? "" : "s"}.`}
          {stored.length > 0 && ` ${waiting} entered here ${waiting === 1 ? "is" : "are"} not on it yet.`}
        </p>
      </div>
      <div>
        <Label htmlFor="known-teams-text">Team numbers for {eventTitle(event)}</Label>
        <Textarea
          id="known-teams-text"
          rows={3}
          inputMode="numeric"
          value={text}
          onChange={(e) => {
            setDraft({ code, text: e.target.value });
            setNotice(null);
          }}
          placeholder="254, 971, 1678 (commas, spaces or new lines)"
          className="text-base"
        />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy || !dirty} onClick={() => void save()}>
          {busy ? "Saving…" : "Save teams"}
        </Button>
        {dirty && (
          <Button variant="glass" disabled={busy} onClick={() => setDraft(null)}>
            Discard changes
          </Button>
        )}
        {notice && (
          <p role={notice.kind === "error" ? "alert" : "status"} className={notice.kind === "ok" ? "text-sm text-emerald-400" : "text-sm text-red-400"}>
            {notice.text}
          </p>
        )}
      </div>
      </div>
      )}
    </GlassPanel>
  );
}
