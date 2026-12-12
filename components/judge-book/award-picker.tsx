"use client";

import { Badge } from "@/components/ui/badge";
import { awardLabel, normalizeAwards } from "@/lib/judge-book/model";
import { useProgramConfig } from "@/lib/program/context";

/** The awards a card is filed under, as small labels (an id the program's list no longer has reads as itself). Nothing when the card has none. */
export function AwardChips({ awards, className }: { awards: readonly string[]; className?: string }) {
  const { judgeBook } = useProgramConfig();
  if (awards.length === 0) return null;
  return (
    <ul className={`flex flex-wrap gap-1.5 ${className ?? ""}`} aria-label="Awards">
      {awards.map((id) => (
        <li key={id}>
          <Badge variant="glass" className="text-[11px]">
            {awardLabel(judgeBook.groups, id)}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

/**
 * Multi-select for a card's awards: one toggle per award, grouped as the program's list is. A card may sit under several awards or none (Unassigned). An award id the
 * list no longer has stays on the card as its own toggle so it can be removed, never silently dropped.
 */
export function AwardPicker({ value, onChange, disabled }: { value: readonly string[]; onChange: (next: string[]) => void; disabled?: boolean }) {
  const { judgeBook } = useProgramConfig();
  const selected = normalizeAwards(value);
  const known = new Set(judgeBook.groups.flatMap((group) => group.awards.map((award) => award.id)));
  const leftovers = selected.filter((id) => !known.has(id));
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  const chip = (id: string, label: string) => {
    const on = selected.includes(id);
    return (
      <button
        key={id}
        type="button"
        aria-pressed={on}
        disabled={disabled}
        onClick={() => toggle(id)}
        style={on ? { background: "var(--theme-gradient)" } : undefined}
        className={`min-h-9 rounded-full border px-3 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-[rgba(var(--glow),0.5)] disabled:opacity-60 [@media(pointer:coarse)]:min-h-11 ${
          on ? "border-transparent text-[var(--color-primary-foreground)]" : "border-[var(--glass-border)] text-[var(--foreground)]"
        }`}
      >
        {label}
      </button>
    );
  };

  return (
    <fieldset className="flex flex-col gap-3" disabled={disabled}>
      <legend className="text-sm font-medium">Awards (optional, pick any number)</legend>
      {judgeBook.groups.map((group) => (
        <div key={group.id}>
          <p className="mb-1.5 text-xs text-[var(--muted-foreground)]">{group.label}</p>
          <div className="flex flex-wrap gap-1.5">{group.awards.map((award) => chip(award.id, award.label))}</div>
        </div>
      ))}
      {leftovers.length > 0 && (
        <div>
          <p className="mb-1.5 text-xs text-[var(--muted-foreground)]">Not in the list any more</p>
          <div className="flex flex-wrap gap-1.5">{leftovers.map((id) => chip(id, id))}</div>
        </div>
      )}
    </fieldset>
  );
}
