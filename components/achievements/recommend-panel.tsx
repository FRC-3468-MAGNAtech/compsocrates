"use client";

import { useId, useState } from "react";
import { ChevronRight, ThumbsUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { GlassPanel } from "@/components/ui/glass-panel";
import type { RecommendTools } from "@/lib/achievements/use-achievements";

/**
 * T-046: "Recommend a scout" for a mentor (Lead Strategist, Team Coach, Team Mentor by default; an admin changes who). Up to `limit` scouts for the current game; a
 * recommended scout's Best Scout score gets the team's bonus. Nobody is told who recommended them. Saving replaces the person's own picks; the server checks the role,
 * the team and eligibility again.
 */
export function RecommendPanel({ tools, defaultOpen = false }: { tools: RecommendTools; defaultOpen?: boolean }) {
  const bodyId = useId();
  const [open, setOpen] = useState(defaultOpen);
  const [picked, setPicked] = useState<string[]>(tools.selected);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const dirty = JSON.stringify([...picked].sort()) !== JSON.stringify([...tools.selected].sort());
  const full = picked.length >= tools.limit;

  const toggle = (uid: string, on: boolean) => {
    setSaved(false);
    setPicked((p) => (on ? (p.includes(uid) || p.length >= tools.limit ? p : [...p, uid]) : p.filter((u) => u !== uid)));
  };
  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await tools.save(picked);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save your recommendations.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-label="Recommend a scout" className="flex flex-col gap-3" data-testid="achievements-recommend">
      {/* T-209: starts collapsed so it stays out of the way; the picks are kept while it is closed. */}
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
        <button
          type="button"
          className="flex min-h-11 w-full items-center gap-2 text-left uppercase tracking-wide"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
          data-testid="recommend-toggle"
        >
          <ChevronRight className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden />
          Recommend a scout
          <span className="ml-auto text-xs font-normal normal-case tracking-normal">
            {picked.length} of {tools.limit} picked
          </span>
        </button>
      </h2>
      {open && (
      <GlassPanel id={bodyId} className="flex flex-col gap-3 text-sm">
        <div className="flex items-start gap-3">
          <ThumbsUp className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-primary)]" aria-hidden />
          <p className="text-[var(--muted-foreground)]">
            Pick up to {tools.limit} scouts who earned a mention for this game. A recommendation adds points to their Best Scout score. Nobody sees who recommended them.
          </p>
        </div>
        {tools.choices.length === 0 ? (
          <p className="text-xs text-[var(--muted-foreground)]" data-testid="recommend-empty">
            There is nobody to recommend yet: no one on the team is eligible for Best Scout.
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2" data-testid="recommend-choices">
            {tools.choices.map((c) => {
              const on = picked.includes(c.uid);
              return (
                <li key={c.uid}>
                  <label className="flex min-h-11 items-center gap-2">
                    <Checkbox checked={on} disabled={saving || (!on && full)} onCheckedChange={(v) => toggle(c.uid, v === true)} aria-label={c.name} data-testid={`recommend-${c.uid}`} />
                    {c.name}
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        <p className="text-xs text-[var(--muted-foreground)]" aria-live="polite">
          {picked.length} of {tools.limit} picked.
        </p>
        {error && (
          <p role="alert" className="text-sm text-red-400" data-testid="recommend-error">
            {error}
          </p>
        )}
        {saved && !dirty && (
          <p role="status" className="text-sm text-emerald-400" data-testid="recommend-saved">
            Saved.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button className="min-h-11" disabled={!dirty || saving} onClick={() => void save()} data-testid="recommend-save">
            {saving ? "Saving…" : "Save recommendations"}
          </Button>
          <Button variant="ghost" className="min-h-11" disabled={!dirty || saving} onClick={() => setPicked(tools.selected)}>
            Undo changes
          </Button>
        </div>
      </GlassPanel>
      )}
    </section>
  );
}
