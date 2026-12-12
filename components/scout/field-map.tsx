"use client";

import { useState } from "react";
import { CounterControl } from "@/components/scout/counter-control";
import { FieldToggle } from "@/components/scout/field-toggle";
import { pointerCountKey, pointerItems, pointerOwnerKey, pointerToggleKey, type PointerAlliance } from "@/lib/forms/alliance-pointers";
import { FIELD_MAP_MAX_COUNT, SEATS, turnPoint, turnRect, type Seat } from "@/lib/forms/field-map";
import type { AlliancePointers, FormValue, FormValues, MapLandmark, MapPoint } from "@/lib/forms/types";
import { cn } from "@/lib/utils";

const OWNERS: { id: PointerAlliance | ""; label: string; on: string }[] = [
  { id: "red", label: "Red", on: "border-red-400/60 bg-red-500/25 text-red-100" },
  { id: "blue", label: "Blue", on: "border-blue-400/60 bg-blue-500/25 text-blue-100" },
  { id: "", label: "Nobody", on: "border-[var(--glass-border)] bg-white/15 text-[var(--foreground)]" },
];

const TONE_FILL: Record<MapLandmark["tone"], string> = { red: "fill-red-500/35", blue: "fill-blue-500/35", neutral: "fill-white/10" };
const OWNER_FILL: Record<PointerAlliance, string> = { red: "fill-red-500", blue: "fill-blue-500" };

/** The alliance's end-of-match record of each item, shown in the same panel to the scout whose role records it (the flowers' owners, contents and bonus). */
export type FieldMapEndState = {
  fieldKey: string;
  config: AlliancePointers;
  values: FormValues;
  /** The alliance the scout is scouting (an item's points count only when it owns the item); null until a match and robot are picked. */
  scouted: PointerAlliance | null;
  pointsPer?: number;
  toggleLabel?: string;
  togglePoints?: number;
  onChange: (key: string, value: FormValue) => void;
};

/**
 * T-290: an overhead map of the field with numbered items (a game's flowers), turned so the scout's own side is at the bottom. Under it, one card per item
 * with what the scouted robot put there; for the scout whose role records the alliance's end-of-match state, each card also holds the item's owner
 * (Red / Blue / Nobody, the color of the top-most nectar), what is in it and the bonus toggle. The numbers stay with the items whatever the seat.
 */
export function FieldMap({
  label,
  itemLabel = "Item",
  items,
  landmarks = [],
  seat,
  placed,
  onPlaced,
  endState,
  disabled,
}: {
  label: string;
  itemLabel?: string;
  items: readonly MapPoint[];
  landmarks?: readonly MapLandmark[];
  seat: Seat;
  /** What the scouted robot put in each item (one count per item, in item order). */
  placed: readonly number[];
  onPlaced: (item: number, count: number) => void;
  endState?: FieldMapEndState | null;
  disabled?: boolean;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const owners = endState ? pointerItems(endState.values, endState.fieldKey, endState.config.items) : [];
  const seatLabel = SEATS.find((s) => s.id === seat)?.label ?? "";
  // the field is 0..100; landmarks such as alliance areas reach outside it
  const P = (v: number) => v * 100;

  return (
    <div className={cn("glass-card flex flex-col gap-3 p-4", disabled && "opacity-60")} role="group" aria-label={label} data-testid="field-map">
      <div className="flex items-baseline justify-between gap-3">
        <div className="text-sm font-semibold">{label}</div>
        <div className="text-xs text-[var(--muted-foreground)]" data-testid="field-map-seat">
          Seen from: {seatLabel}
        </div>
      </div>

      <svg viewBox="-22 -22 144 144" className="mx-auto w-full max-w-72" role="img" aria-label={`${label}, seen from the ${seatLabel.toLowerCase()}`}>
        <rect x={0} y={0} width={100} height={100} rx={2} className="fill-white/5" stroke="var(--glass-border)" strokeWidth={1} />
        {landmarks.map((l, i) => {
          const r = turnRect(l, seat);
          return <rect key={`l${i}`} x={P(r.x)} y={P(r.y)} width={P(r.w)} height={P(r.h)} rx={1.5} className={TONE_FILL[l.tone]} />;
        })}
        {items.map((p, i) => {
          const at = turnPoint(p, seat);
          const owner = owners[i]?.owner ?? null;
          const isSelected = selected === i + 1;
          return (
            <g key={`i${i}`} data-testid={`field-map-item-${i + 1}`}>
              <circle cx={P(at.x)} cy={P(at.y)} r={isSelected ? 9 : 8} className={cn(owner ? OWNER_FILL[owner] : "fill-yellow-400", isSelected ? "stroke-white" : "stroke-black/40")} strokeWidth={isSelected ? 2 : 1} />
              <text x={P(at.x)} y={P(at.y)} textAnchor="middle" dominantBaseline="central" fontSize={10} fontWeight={700} className={owner ? "fill-white" : "fill-black"}>
                {i + 1}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {items.map((_, i) => {
          const item = i + 1;
          const own = owners[i];
          return (
            <div
              key={item}
              className={cn("flex flex-col gap-2 rounded-2xl border p-3", selected === item ? "border-white/40 bg-white/10" : "border-[var(--glass-border)] bg-white/5")}
              onFocusCapture={() => setSelected(item)}
              onPointerDown={() => setSelected(item)}
              data-testid={`field-map-card-${item}`}
            >
              <div className="text-sm font-semibold">
                {itemLabel} {item}
              </div>
              <CounterControl label="Placed by this robot" value={placed[i] ?? 0} min={0} max={FIELD_MAP_MAX_COUNT} step={1} disabled={disabled} onChange={(v) => onPlaced(item, v)} />
              {endState && own && (
                <>
                  <div role="group" aria-label={`${itemLabel} ${item} owner (top-most nectar)`} className="grid grid-cols-3 gap-2">
                    {OWNERS.map((o) => {
                      const on = (own.owner ?? "") === o.id;
                      return (
                        <button
                          key={o.label}
                          type="button"
                          aria-pressed={on}
                          disabled={disabled}
                          onClick={() => endState.onChange(pointerOwnerKey(endState.fieldKey, item), o.id)}
                          className={cn(
                            "min-h-11 rounded-xl border px-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                            on ? o.on : "border-[var(--glass-border)] bg-white/5 text-[var(--muted-foreground)] hover:bg-white/10"
                          )}
                        >
                          {o.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-xs text-[var(--muted-foreground)]">Owner: the color of the top-most nectar.</p>
                  <CounterControl
                    label={`In ${itemLabel.toLowerCase()} ${item} at the end`}
                    pointsPer={endState.pointsPer}
                    value={own.count}
                    min={0}
                    step={1}
                    disabled={disabled}
                    onChange={(v) => endState.onChange(pointerCountKey(endState.fieldKey, item), v)}
                  />
                  {endState.config.toggleKey && endState.toggleLabel && (
                    <FieldToggle label={endState.toggleLabel} pointsWhenOn={endState.togglePoints} checked={own.toggle} disabled={disabled} onChange={(v) => endState.onChange(pointerToggleKey(endState.fieldKey, item), v)} />
                  )}
                  <p className="text-xs text-[var(--muted-foreground)]" aria-live="polite">
                    {own.owner === null ? "Nobody owns it: no points." : endState.scouted === null ? "Pick the match and robot to count its points." : own.owner === endState.scouted ? "Counts for the alliance you are scouting." : "Opposing alliance: no points."}
                  </p>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Where the scout sits (a device preference): picked once in Pre-Match, the field map turns to match. */
export function SeatPicker({ seat, onChange }: { seat: Seat; onChange: (seat: Seat) => void }) {
  return (
    <div className="glass-card flex flex-col gap-2 p-3" data-testid="seat-picker">
      <div className="text-sm font-semibold">
        Where are you sitting?
        <span className="block text-xs font-normal text-[var(--muted-foreground)]">The field map turns so your side is at the bottom. This device remembers it.</span>
      </div>
      <div role="radiogroup" aria-label="Where are you sitting?" className="grid grid-cols-2 gap-2">
        {SEATS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={seat === s.id}
            onClick={() => onChange(s.id)}
            className={cn(
              "min-h-11 rounded-xl border px-2 text-sm font-semibold transition-colors",
              seat === s.id ? "border-white/40 bg-white/15" : "border-[var(--glass-border)] bg-white/5 text-[var(--muted-foreground)] hover:bg-white/10"
            )}
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>
  );
}
