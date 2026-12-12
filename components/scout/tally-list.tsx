"use client";

import { Plus, Undo2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { coerceTallyList, TALLY_LIST_DEFAULTS, tallyRange, tallyStats } from "@/lib/forms/values";
import { springSnappy } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** "volley" → "volleys", "push" → "pushes". */
export const plural = (word: string): string => (/(s|sh|ch|x|z)$/.test(word) ? `${word}es` : `${word}s`);

/**
 * T-290: a list of taps that each hold an estimate (the `tallyList` field): a volley's balls, a push's balls. One big "+ Volley" button adds a tap at the
 * highest value (a robot that shoots usually empties itself), Undo removes the last one, and the selected tap (the newest, or one the scout picks) can be
 * lowered on a row of number buttons. Built for one hand on a phone: the add button is a full-width 56px target, every other button 44px.
 */
export function TallyList({
  label,
  value,
  onChange,
  disabled,
  min,
  max,
  maxCycles = TALLY_LIST_DEFAULTS.maxCycles,
  itemLabel,
  icon,
  helpText,
}: {
  label: string;
  value: number[];
  onChange: (value: number[]) => void;
  disabled?: boolean;
  min?: number;
  max?: number;
  maxCycles?: number;
  itemLabel?: string;
  icon?: ReactNode;
  helpText?: string;
}) {
  const range = tallyRange({ min, max });
  const item = itemLabel?.trim() || "Tap";
  const [picked, setPicked] = useState<number | null>(null);
  const selected = value.length === 0 ? null : picked !== null && picked < value.length ? picked : value.length - 1;
  const full = value.length >= maxCycles;
  const stats = tallyStats(value);
  const values = Array.from({ length: range.max - range.min + 1 }, (_, i) => range.min + i);

  const set = (next: number[]) => onChange(coerceTallyList({ ...range, maxCycles }, next));
  const add = () => {
    if (full) return;
    set([...value, range.max]);
    setPicked(null);
  };
  const undo = () => {
    set(value.slice(0, -1));
    setPicked(null);
  };
  const change = (index: number, n: number) => set(value.map((v, i) => (i === index ? n : v)));

  return (
    <div className={cn("glass-card flex flex-col gap-3 p-4", disabled && "opacity-60")} role="group" aria-label={label} data-testid="tally-list">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-semibold">
            {icon}
            {label}
          </div>
          {helpText && <div className="text-xs text-[var(--muted-foreground)]">{helpText}</div>}
        </div>
        <output aria-live="polite" className="shrink-0 text-right tabular-nums" data-testid="tally-summary">
          <span className="block text-2xl font-bold leading-none">{stats.total}</span>
          <span className="text-xs text-[var(--muted-foreground)]">
            {stats.count} {stats.count === 1 ? item.toLowerCase() : plural(item.toLowerCase())}
          </span>
        </output>
      </div>

      <div className="flex items-center gap-2">
        <motion.button
          type="button"
          disabled={disabled || full}
          whileTap={disabled ? undefined : { scale: 0.97 }}
          transition={springSnappy}
          onClick={add}
          aria-label={`Add a ${item.toLowerCase()} to ${label}, counted as ${range.max}`}
          className="flex h-14 min-w-0 flex-1 items-center justify-center gap-2 rounded-2xl text-base font-semibold text-[var(--color-primary-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--glow),0.6)] disabled:opacity-60"
          style={{ background: "var(--theme-gradient)" }}
        >
          <Plus className="h-5 w-5" aria-hidden />
          {full ? "Limit reached" : item}
        </motion.button>
        <button
          type="button"
          disabled={disabled || value.length === 0}
          onClick={undo}
          aria-label={`Undo the last ${item.toLowerCase()} of ${label}`}
          className="glass-card flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[var(--glass-border)] text-[var(--muted-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--glow),0.6)] disabled:opacity-40"
        >
          <Undo2 className="h-5 w-5" aria-hidden />
        </button>
      </div>

      {selected !== null && (
        <div className="flex flex-col gap-2">
          <div className="text-xs text-[var(--muted-foreground)]">
            {item} {selected + 1}: how many?
          </div>
          <div className="flex gap-1.5" role="radiogroup" aria-label={`${item} ${selected + 1} of ${label}`}>
            {values.map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={value[selected] === n}
                disabled={disabled}
                onClick={() => change(selected, n)}
                className={cn(
                  "flex h-11 min-w-11 flex-1 items-center justify-center rounded-xl text-base font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--glow),0.6)]",
                  value[selected] === n ? "text-[var(--color-primary-foreground)]" : "bg-white/5 hover:bg-white/10"
                )}
                style={value[selected] === n ? { background: "var(--theme-gradient)" } : undefined}
              >
                {n}
              </button>
            ))}
          </div>
          {value.length > 1 && (
            <ol className="flex flex-wrap gap-1.5" aria-label={`${label}: every ${item.toLowerCase()}`}>
              {value.map((n, i) => (
                <li key={i}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => setPicked(i)}
                    aria-pressed={i === selected}
                    aria-label={`${item} ${i + 1}: ${n}. Select to change`}
                    className={cn(
                      "flex h-11 min-w-11 items-center justify-center rounded-xl px-2 text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgba(var(--glow),0.6)]",
                      i === selected ? "border border-[var(--glass-border)] bg-white/15 font-semibold" : "bg-white/5 hover:bg-white/10"
                    )}
                  >
                    {n}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
