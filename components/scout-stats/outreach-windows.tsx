"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ApiError } from "@/lib/api-client";
import { OUTREACH_LIMITS, localDay, newWindow, validateOutreachInput, type OutreachSettings, type OutreachWindow } from "@/lib/scout-stats/outreach";
import { saveOutreachWindows } from "@/lib/scout-stats/use-outreach";

/** Radix Select cannot hold an empty value, so "every date" is this sentinel; the page state uses "" for it. */
const ALL_DATES = "all";

/** "Mar 3 to Mar 5" style label for a window, from its stored days (no time zone: they are plain dates). */
export function windowRange(w: Pick<OutreachWindow, "startDate" | "endDate">): string {
  return w.startDate === w.endDate ? w.startDate : `${w.startDate} to ${w.endDate}`;
}

/** T-048: limit the Guest Scout Accuracy page to one outreach event's days. `value` is a window id, or "" for every date. */
export function OutreachFilter({ windows, value, onChange }: { windows: readonly OutreachWindow[]; value: string; onChange: (id: string) => void }) {
  const picked = windows.find((w) => w.id === value);
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="guest-accuracy-outreach">Outreach event</Label>
      <Select value={picked ? picked.id : ALL_DATES} onValueChange={(v) => onChange(v === ALL_DATES ? "" : v)}>
        <SelectTrigger id="guest-accuracy-outreach" className="w-64" data-testid="outreach-select">
          <SelectValue>{picked ? picked.name : "All dates"}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_DATES}>All dates</SelectItem>
          {windows.map((w) => (
            <SelectItem key={w.id} value={w.id}>
              {w.name} ({windowRange(w)})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

const idSuffix = () => Math.random().toString(36).slice(2, 10);

/**
 * T-048: the admin's list of outreach events (a name, a first and a last day). Saved through the server route with the version this editor started from; a clash with another admin becomes a
 * message and "Load latest". Both programs use this one editor. The days are plain dates; a session counts on the day it finished.
 */
export function OutreachEditor({ program, settings, onSaved, onReload }: { program: string; settings: OutreachSettings; onSaved: (s: OutreachSettings) => void; onReload: () => void }) {
  const [draft, setDraft] = useState<OutreachWindow[]>(settings.windows);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const check = validateOutreachInput({ windows: draft });
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings.windows);
  const today = localDay(new Date().toISOString()) ?? "2026-01-01";

  const patch = (id: string, change: Partial<OutreachWindow>) => {
    setJustSaved(false);
    setDraft((d) => d.map((w) => (w.id === id ? { ...w, ...change } : w)));
  };

  const save = async () => {
    if (!check.ok) return;
    setSaving(true);
    setError(null);
    setJustSaved(false);
    try {
      const next = await saveOutreachWindows(program, settings.version, check.windows);
      setDraft(next.windows);
      onSaved(next);
      setJustSaved(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === "conflict") setConflict(true);
      else setError(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <GlassPanel className="flex flex-col gap-3" data-testid="outreach-editor">
      <div className="flex flex-col gap-1">
        <h2 className="text-sm font-semibold">Outreach events</h2>
        <p className="max-w-xl text-sm text-[var(--muted-foreground)]">
          Name each outreach event with its first and last day. The table above can then be limited to one event: a guest practice session counts on the day it was finished, both end days included.
        </p>
      </div>

      {draft.length === 0 && <p className="text-xs text-[var(--muted-foreground)]">No outreach events yet.</p>}
      <ul className="flex flex-col gap-3">
        {draft.map((w, i) => (
          <li key={w.id} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[1fr_9.5rem_9.5rem_auto]" data-testid={`outreach-row-${i}`}>
            <label className="flex flex-col gap-1 text-xs text-[var(--muted-foreground)]">
              Name
              <Input value={w.name} maxLength={OUTREACH_LIMITS.nameMax} disabled={saving} onChange={(e) => patch(w.id, { name: e.target.value })} data-testid={`outreach-name-${i}`} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-[var(--muted-foreground)]">
              First day
              <Input type="date" value={w.startDate} disabled={saving} onChange={(e) => patch(w.id, { startDate: e.target.value })} data-testid={`outreach-start-${i}`} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-[var(--muted-foreground)]">
              Last day
              <Input type="date" value={w.endDate} disabled={saving} onChange={(e) => patch(w.id, { endDate: e.target.value })} data-testid={`outreach-end-${i}`} />
            </label>
            <Button variant="ghost" className="min-h-11" disabled={saving} aria-label={`Remove ${w.name || "this outreach event"}`} onClick={() => setDraft((d) => d.filter((x) => x.id !== w.id))}>
              <X className="h-4 w-4" aria-hidden />
            </Button>
          </li>
        ))}
      </ul>

      <Button variant="outline" className="min-h-11 self-start" disabled={saving || draft.length >= OUTREACH_LIMITS.windowsMax} onClick={() => setDraft((d) => [...d, newWindow(today, idSuffix())])} data-testid="outreach-add">
        <Plus className="mr-1 h-4 w-4" aria-hidden />
        Add an outreach event
      </Button>

      {!check.ok && dirty && (
        <p role="alert" className="text-sm text-red-400" data-testid="outreach-invalid">
          {check.error}
        </p>
      )}
      {conflict && (
        <div role="alert" data-testid="outreach-conflict" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3 text-sm">
          <span>Someone else saved changes while you were editing. Your edits were not saved.</span>
          <Button variant="outline" className="min-h-11" onClick={onReload}>
            Load latest
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-400" data-testid="outreach-save-error">
          {error}
        </p>
      )}
      {justSaved && !dirty && (
        <p role="status" className="text-sm text-emerald-400" data-testid="outreach-saved">
          Saved.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={!dirty || saving || !check.ok} onClick={() => void save()} data-testid="outreach-save">
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button variant="ghost" className="min-h-11" disabled={!dirty || saving} onClick={() => setDraft(settings.windows)}>
          Discard changes
        </Button>
      </div>
    </GlassPanel>
  );
}
