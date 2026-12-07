"use client";

import { useId, type ReactNode } from "react";
import { CounterControl } from "@/components/scout/counter-control";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { FieldToggle } from "@/components/scout/field-toggle";
import { pointerCountKey, pointerItems, pointerOwnerKey, pointerToggleKey, type PointerAlliance } from "@/lib/forms/alliance-pointers";
import type { AlliancePointers, FormValue, FormValues } from "@/lib/forms/types";

const ALLIANCES: { id: PointerAlliance; label: string; on: string }[] = [
  { id: "red", label: "Red", on: "border-red-400/60 bg-red-500/25 text-red-100" },
  { id: "blue", label: "Blue", on: "border-blue-400/60 bg-blue-500/25 text-blue-100" },
];

/**
 * A counter that can be recorded per item with its owning alliance (T-043). The switch is a device preference; while it is on, the counter is
 * replaced by one counter per item with a red / blue choice under it. `children` is the ordinary counter, shown while the switch is off.
 * Only offered once the scouted alliance is known (`scouted` not null): the points of an item count only when its owner is that alliance.
 */
export function AlliancePointersPanel({
  fieldKey,
  config,
  pointsPer,
  toggleLabel,
  togglePoints,
  values,
  scouted,
  on,
  onToggle,
  disabled,
  onChange,
  children,
}: {
  fieldKey: string;
  config: AlliancePointers;
  pointsPer?: number;
  /** The label and points of the toggle that follows each item's owner (`config.toggleKey`), when the config names one. */
  toggleLabel?: string;
  togglePoints?: number;
  values: FormValues;
  scouted: PointerAlliance | null;
  on: boolean;
  onToggle: (on: boolean) => void;
  disabled?: boolean;
  onChange: (key: string, value: FormValue) => void;
  children: ReactNode;
}) {
  const switchId = useId();
  // No scouted alliance yet (no match and robot picked): the switch still shows, off and disabled, saying what unlocks it, so it can be found.
  if (scouted === null) {
    return (
      <div className="flex flex-col gap-3" data-testid="alliance-pointers">
        <div className="glass-card flex items-center justify-between gap-3 p-3">
          <label htmlFor={switchId} className="min-w-0 text-sm font-semibold">
            {config.label}
            <span className="block text-xs font-normal text-[var(--muted-foreground)]" data-testid="alliance-pointers-locked">
              {`Pick a match and the robot you are scouting to record each ${config.itemLabel.toLowerCase()} by its owner.`}
            </span>
          </label>
          <Switch id={switchId} checked={false} disabled aria-label={config.label} />
        </div>
        {children}
      </div>
    );
  }
  const items = pointerItems(values, fieldKey, config.items);
  const scoutedLabel = ALLIANCES.find((a) => a.id === scouted)?.label ?? scouted;
  return (
    <div className="flex flex-col gap-3" data-testid="alliance-pointers">
      <div className="glass-card flex items-center justify-between gap-3 p-3">
        <label htmlFor={switchId} className="min-w-0 cursor-pointer text-sm font-semibold">
          {config.label}
          <span className="block text-xs font-normal text-[var(--muted-foreground)]">
            {on ? `Only ${config.itemLabel.toLowerCase()}s owned by the ${scoutedLabel} alliance (the one you are scouting) count.` : "Record each by its owner instead of one total."}
          </span>
        </label>
        <Switch id={switchId} checked={on} disabled={disabled} onCheckedChange={onToggle} aria-label={config.label} />
      </div>
      {on && config.ownedKey ? (
        <p className="text-sm font-semibold" aria-live="polite" data-testid="alliance-pointers-owned">
          {`${config.itemLabel}s owned by the ${scoutedLabel} alliance: ${items.filter((p) => p.owner === scouted).length} of ${config.items}`}
        </p>
      ) : null}
      {on ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {items.map((p) => {
            const counted = p.owner === scouted;
            return (
              <div key={p.item} data-field-key={pointerCountKey(fieldKey, p.item)} className="flex flex-col gap-2">
                <CounterControl label={`${config.itemLabel} ${p.item}`} pointsPer={pointsPer} value={p.count} disabled={disabled} onChange={(v) => onChange(pointerCountKey(fieldKey, p.item), v)} />
                {config.toggleKey && toggleLabel && (
                  <FieldToggle label={`${config.itemLabel} ${p.item}: ${toggleLabel}`} pointsWhenOn={togglePoints} checked={p.toggle} disabled={disabled} onChange={(v) => onChange(pointerToggleKey(fieldKey, p.item), v)} />
                )}
                <div role="group" aria-label={`${config.itemLabel} ${p.item} owner`} className="grid grid-cols-2 gap-2">
                  {ALLIANCES.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      aria-pressed={p.owner === a.id}
                      disabled={disabled}
                      onClick={() => onChange(pointerOwnerKey(fieldKey, p.item), p.owner === a.id ? "" : a.id)}
                      className={cn(
                        "min-h-11 rounded-xl border px-3 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                        p.owner === a.id ? a.on : "border-[var(--glass-border)] bg-white/5 text-[var(--muted-foreground)] hover:bg-white/10"
                      )}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[var(--muted-foreground)]" aria-live="polite">
                  {p.owner === null ? "Choose the owner to count this one." : counted ? "Counts for the alliance you are scouting." : "Opposing alliance: no points."}
                </p>
              </div>
            );
          })}
        </div>
      ) : (
        children
      )}
    </div>
  );
}
