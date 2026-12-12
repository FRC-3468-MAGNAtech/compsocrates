"use client";

import { useEffect, useRef, useState } from "react";
import { CounterControl } from "@/components/scout/counter-control";
import { FieldToggle } from "@/components/scout/field-toggle";
import { pointerCountKey, pointerItems, pointerOwnerKey, pointerToggleKey, type PointerAlliance } from "@/lib/forms/alliance-pointers";
import { FIELD_MAP_MAX_COUNT, SEATS, turnPoint, turnRect, type Seat } from "@/lib/forms/field-map";
import type { AlliancePointers, FormValue, FormValues, MapLandmark, MapPoint } from "@/lib/forms/types";
import { cn } from "@/lib/utils";
import { isNarrowWidth, useElementWidth } from "@/lib/use-element-width";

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
 * The overhead drawing of the field, turned so the seat's side is at the bottom. With `onSelect` each numbered item is a button (a larger, invisible
 * hit circle around it, so a finger can find it on a phone); `you` writes "You" under the bottom edge (the seat picker's preview, T-301).
 */
function FieldMapDrawing({
  items,
  landmarks = [],
  seat,
  owners = [],
  selected = null,
  onSelect,
  itemLabel = "Item",
  label,
  you = false,
  className,
}: {
  items: readonly MapPoint[];
  landmarks?: readonly MapLandmark[];
  seat: Seat;
  owners?: readonly { owner: PointerAlliance | null }[];
  selected?: number | null;
  onSelect?: (item: number) => void;
  itemLabel?: string;
  label: string;
  you?: boolean;
  className?: string;
}) {
  // the field is 0..100; landmarks such as alliance areas reach outside it
  const P = (v: number) => v * 100;
  return (
    <svg viewBox="-22 -22 144 144" className={className} role={onSelect ? "group" : "img"} aria-label={label}>
      <rect x={0} y={0} width={100} height={100} rx={2} className="fill-white/5" stroke="var(--glass-border)" strokeWidth={1} />
      {landmarks.map((l, i) => {
        const r = turnRect(l, seat);
        return <rect key={`l${i}`} x={P(r.x)} y={P(r.y)} width={P(r.w)} height={P(r.h)} rx={1.5} className={TONE_FILL[l.tone]} />;
      })}
      {items.map((p, i) => {
        const at = turnPoint(p, seat);
        const owner = owners[i]?.owner ?? null;
        const isSelected = selected === i + 1;
        const pick = onSelect ? () => onSelect(i + 1) : undefined;
        return (
          <g
            key={`i${i}`}
            data-testid={`field-map-item-${i + 1}`}
            {...(pick
              ? {
                  role: "button",
                  tabIndex: 0,
                  "aria-label": `${itemLabel} ${i + 1}`,
                  "aria-pressed": isSelected,
                  className: "cursor-pointer outline-none [&:focus-visible>circle:nth-child(2)]:stroke-white",
                  onClick: pick,
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      pick();
                    }
                  },
                }
              : {})}
          >
            {pick && <circle cx={P(at.x)} cy={P(at.y)} r={14} className="fill-transparent" />}
            <circle cx={P(at.x)} cy={P(at.y)} r={isSelected ? 9 : 8} className={cn(owner ? OWNER_FILL[owner] : "fill-yellow-400", isSelected ? "stroke-white" : "stroke-black/40")} strokeWidth={isSelected ? 2 : 1} />
            <text x={P(at.x)} y={P(at.y)} textAnchor="middle" dominantBaseline="central" fontSize={10} fontWeight={700} className={cn("pointer-events-none", owner ? "fill-white" : "fill-black")}>
              {i + 1}
            </text>
          </g>
        );
      })}
      {you && (
        <text x={50} y={116} textAnchor="middle" fontSize={11} fontWeight={700} className="fill-[var(--foreground)]">
          You
        </text>
      )}
    </svg>
  );
}

/** Whether an item's contents score for the scouted alliance (alliance not known yet: treated as scoring, so nothing is hidden before a match is picked). */
function scoresFor(owner: PointerAlliance | null, scouted: PointerAlliance | null): boolean {
  return owner !== null && (scouted === null || owner === scouted);
}

const OWNER_BG: Record<PointerAlliance, string> = { red: "bg-red-500/70", blue: "bg-blue-500/70" };

/**
 * T-303: a column the scout fills to the height of what is in the item (a flower), one level per element up to a full item; the number shows at once, also
 * while dragging. Tap a level to fill to it, tap the top filled level again to take one off, or drag. The counter beside it stays for an exact or larger count.
 */
function FillGauge({
  max,
  value,
  label,
  tone,
  disabled,
  onChange,
  onDone,
}: {
  max: number;
  value: number;
  label: string;
  tone: PointerAlliance | null;
  disabled?: boolean;
  onChange: (value: number) => void;
  /** After a tap or drag ends (the end record's auto-advance). */
  onDone?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ moved: boolean; start: number } | null>(null);
  const [live, setLive] = useState<number | null>(null);
  const current = Math.min(value, max);
  const shown = live ?? current;
  const over = live === null && value > max;
  const levelAt = (y: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || r.height === 0) return 0;
    return Math.max(0, Math.min(max, Math.ceil(((r.bottom - y) / r.height) * max)));
  };
  const step = (v: number) => onChange(Math.max(0, Math.min(max, v)));

  return (
    <div className="flex shrink-0 flex-col items-center gap-1">
      <div
        ref={ref}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={shown}
        aria-valuetext={`${shown}${over ? " or more" : ""} of ${max}`}
        aria-disabled={disabled || undefined}
        data-testid="fill-gauge"
        className={cn(
          "flex w-14 touch-none select-none flex-col-reverse gap-0.5 rounded-xl border border-[var(--glass-border)] bg-white/5 p-1 outline-none focus-visible:ring-2 focus-visible:ring-white/60",
          disabled ? "opacity-60" : "cursor-pointer"
        )}
        style={{ height: `${max * 1.6 + 0.5}rem` }}
        onPointerDown={(e) => {
          if (disabled) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const level = levelAt(e.clientY);
          drag.current = { moved: false, start: level };
          setLive(level);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const level = levelAt(e.clientY);
          if (level !== d.start) d.moved = true;
          setLive(level);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          if (!d) return;
          drag.current = null;
          const level = levelAt(e.clientY);
          setLive(null);
          onChange(!d.moved && level === current && level > 0 ? level - 1 : level);
          onDone?.();
        }}
        onPointerCancel={() => {
          drag.current = null;
          setLive(null);
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          const to = e.key === "ArrowUp" || e.key === "ArrowRight" ? current + 1 : e.key === "ArrowDown" || e.key === "ArrowLeft" ? current - 1 : e.key === "Home" ? 0 : e.key === "End" ? max : null;
          if (to === null) return;
          e.preventDefault();
          step(to);
        }}
      >
        {Array.from({ length: max }, (_, i) => (
          <span key={i} aria-hidden className={cn("min-h-0 flex-1 rounded-md transition-colors", i < shown ? (tone ? OWNER_BG[tone] : "bg-[image:var(--theme-gradient)]") : "bg-white/5")} />
        ))}
      </div>
      <div className="text-lg font-bold tabular-nums" aria-hidden data-testid="fill-gauge-number">
        {shown}
        {over ? "+" : ""}
      </div>
    </div>
  );
}

type Answer = { kind: "owner"; owner: PointerAlliance | null } | { kind: "fill" };

/**
 * One item's end-of-match record: its owner (Red / Blue / Nobody, the color of the top-most nectar), then, only while it scores for the scouted alliance
 * (T-305), its fill gauge (T-303), the exact count and the bonus toggle.
 */
function EndRecord({
  item,
  itemLabel,
  own,
  endState,
  disabled,
  ownerHint = true,
  onAnswer,
}: {
  item: number;
  itemLabel: string;
  own: { owner: PointerAlliance | null; count: number; toggle: boolean };
  endState: FieldMapEndState;
  disabled?: boolean;
  onAnswer?: (answer: Answer) => void;
  /** T-308: off where the panel says it once above the cards (FieldMapEndRecord) */
  ownerHint?: boolean;
}) {
  const scoring = scoresFor(own.owner, endState.scouted);
  const fillMax = endState.config.fillMax;
  const setCount = (v: number) => endState.onChange(pointerCountKey(endState.fieldKey, item), v);
  return (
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
              onClick={() => {
                endState.onChange(pointerOwnerKey(endState.fieldKey, item), o.id);
                onAnswer?.({ kind: "owner", owner: o.id === "" ? null : o.id });
              }}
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
      {ownerHint && <p className="text-xs text-[var(--muted-foreground)]">Owner: the color of the top-most nectar.</p>}
      {scoring && (
        <>
          {fillMax !== undefined && (
            // the gauge and its help side by side; the exact counter and the bonus toggle full width below (a phone has no room for three across)
            <div className="flex items-end gap-3">
              <FillGauge
                max={fillMax}
                value={own.count}
                label={`How full is ${itemLabel.toLowerCase()} ${item}`}
                tone={own.owner}
                disabled={disabled}
                onChange={setCount}
                onDone={() => onAnswer?.({ kind: "fill" })}
              />
              <p className="min-w-0 flex-1 pb-9 text-xs text-[var(--muted-foreground)]">
                Tap or drag the column to how full {itemLabel.toLowerCase()} {item} is (a full {itemLabel.toLowerCase()} holds {fillMax}). Tap the top level again to take one off, or count exactly below.
              </p>
            </div>
          )}
          <CounterControl label={`In ${itemLabel.toLowerCase()} ${item} at the end`} pointsPer={endState.pointsPer} value={own.count} min={0} step={1} disabled={disabled} onChange={setCount} />
          {endState.config.toggleKey && endState.toggleLabel && (
            <FieldToggle label={endState.toggleLabel} pointsWhenOn={endState.togglePoints} checked={own.toggle} disabled={disabled} onChange={(v) => endState.onChange(pointerToggleKey(endState.fieldKey, item), v)} />
          )}
        </>
      )}
      <p className="text-xs text-[var(--muted-foreground)]" aria-live="polite">
        {own.owner === null ? "Nobody owns it: no points." : endState.scouted === null ? "Pick the match and robot to count its points." : own.owner === endState.scouted ? "Counts for the alliance you are scouting." : "Opposing alliance: no points."}
      </p>
    </>
  );
}

/** T-300: in a narrow panel (a phone, the practice form column), which item's card shows ("Show all", off by default, shows every card). */
function PickRow({ itemLabel, count, selected, showAll, onShowAll }: { itemLabel: string; count: number; selected: number | null; showAll: boolean; onShowAll: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <p className="text-xs text-[var(--muted-foreground)]" aria-live="polite" data-testid="field-map-hint">
        {showAll ? `All ${count} shown.` : selected === null ? `Tap a ${itemLabel.toLowerCase()} on the map to record it.` : `${itemLabel} ${selected}`}
      </p>
      <button
        type="button"
        aria-pressed={showAll}
        onClick={() => onShowAll(!showAll)}
        data-testid="field-map-show-all"
        className={cn(
          "min-h-11 shrink-0 rounded-xl border px-3 text-sm font-semibold transition-colors",
          showAll ? "border-white/40 bg-white/15" : "border-[var(--glass-border)] bg-white/5 text-[var(--muted-foreground)]"
        )}
      >
        Show all
      </button>
    </div>
  );
}

function ItemCard({ item, selected, onPick, children }: { item: number; selected: boolean; onPick: (item: number) => void; children: React.ReactNode }) {
  return (
    <div
      className={cn("flex flex-col gap-2 rounded-2xl border p-3", selected ? "border-white/40 bg-white/10" : "border-[var(--glass-border)] bg-white/5")}
      onFocusCapture={() => onPick(item)}
      onPointerDown={() => onPick(item)}
      data-testid={`field-map-card-${item}`}
    >
      {children}
    </div>
  );
}

/**
 * T-290: an overhead map of the field with numbered items (a game's flowers), turned so the scout's own side is at the bottom. Under it, one card per item
 * with what the scouted robot put there; with `endState` (a form that shows the end-of-match record here, not in a later section), each card also holds
 * the item's end-of-match record. The numbers stay with the items whatever the seat.
 * T-300: tapping an item on the map picks its card. In a narrow panel (a phone, or the practice form column on a computer, T-308) only the picked
 * card shows (all four at once meant too much scrolling); "Show all",
 * off by default, shows every card.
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
  tapToPick = false,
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
  /** T-308: always pick one item at a time, whatever the width (the practice workspace's form panel, which can be dragged wide) */
  tapToPick?: boolean;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  // T-308: phone-like by the panel's own width, so the practice workspace's narrow form column on a computer behaves like a phone
  const { ref: rootRef, width } = useElementWidth<HTMLDivElement>();
  const narrow = tapToPick || isNarrowWidth(width);
  const owners = endState ? pointerItems(endState.values, endState.fieldKey, endState.config.items) : [];
  const seatLabel = SEATS.find((s) => s.id === seat)?.label ?? "";
  const onlyPicked = narrow && !showAll;

  return (
    <div ref={rootRef} className={cn("glass-card @container flex flex-col gap-3 p-4", disabled && "opacity-60")} role="group" aria-label={label} data-testid="field-map">
      <div className="flex items-baseline justify-between gap-3">
        <div className="text-sm font-semibold">{label}</div>
        <div className="text-xs text-[var(--muted-foreground)]" data-testid="field-map-seat">
          Seen from: {seatLabel}
        </div>
      </div>

      <FieldMapDrawing
        items={items}
        landmarks={landmarks}
        seat={seat}
        owners={owners}
        selected={selected}
        onSelect={setSelected}
        itemLabel={itemLabel}
        label={`${label}, seen from the ${seatLabel.toLowerCase()}`}
        className="mx-auto w-full max-w-72"
      />

      {narrow && <PickRow itemLabel={itemLabel} count={items.length} selected={selected} showAll={showAll} onShowAll={setShowAll} />}

      <div className={cn("grid grid-cols-1 gap-3 @xl:grid-cols-2", onlyPicked && selected === null && "hidden")}>
        {items.map((_, i) => {
          const item = i + 1;
          const own = owners[i];
          if (onlyPicked && selected !== item) return null;
          return (
            <ItemCard key={item} item={item} selected={selected === item} onPick={setSelected}>
              <div className="text-sm font-semibold">
                {itemLabel} {item}
              </div>
              <CounterControl label="Placed by this robot" value={placed[i] ?? 0} min={0} max={FIELD_MAP_MAX_COUNT} step={1} disabled={disabled} onChange={(v) => onPlaced(item, v)} />
              {endState && own && <EndRecord item={item} itemLabel={itemLabel} own={own} endState={endState} disabled={disabled} />}
            </ItemCard>
          );
        })}
      </div>
    </div>
  );
}

/**
 * T-307: the alliance's end-of-match record of every item (each flower's owner, how full it is, its bonus) in its own panel, shown in the form's Endgame
 * (`alliancePointers.endSection`) to the scout whose role records it; Teleop keeps only what the scouted robot placed. With the same map and phone picking
 * as the Teleop panel, plus:
 * - T-304: "All Red" / "All Blue" set every item's owner in one tap (often one alliance owns them all), then the odd one out is fixed by hand;
 * - T-305: an item that scores nothing for the scouted alliance (Nobody's, or the opponent's) asks for no fill or count;
 * - T-306: in a narrow panel (a phone, the practice form column), once an item is answered (a non-scoring owner, or a fill), the next item is picked.
 */
export function FieldMapEndRecord({
  label,
  itemLabel = "Item",
  items,
  landmarks = [],
  seat,
  endState,
  disabled,
  tapToPick = false,
}: {
  label: string;
  itemLabel?: string;
  items: readonly MapPoint[];
  landmarks?: readonly MapLandmark[];
  seat: Seat;
  endState: FieldMapEndState;
  disabled?: boolean;
  /** T-308: always pick one item at a time, whatever the width (the practice workspace's form panel) */
  tapToPick?: boolean;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const { ref: rootRef, width } = useElementWidth<HTMLDivElement>();
  const narrow = tapToPick || isNarrowWidth(width);
  const owners = pointerItems(endState.values, endState.fieldKey, endState.config.items);
  const seatLabel = SEATS.find((s) => s.id === seat)?.label ?? "";
  const onlyPicked = narrow && !showAll;
  const advance = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (advance.current) clearTimeout(advance.current);
  }, []);

  const answered = (item: number, answer: Answer) => {
    if (!onlyPicked) return;
    const owner = answer.kind === "owner" ? answer.owner : owners[item - 1]?.owner ?? null;
    const done = answer.kind === "owner" ? !scoresFor(owner, endState.scouted) : owner !== null;
    if (!done || item >= items.length) return;
    // a short pause, so the scout sees the answer land before the next item opens
    if (advance.current) clearTimeout(advance.current);
    advance.current = setTimeout(() => setSelected((s) => (s === item ? item + 1 : s)), 350);
  };
  const setAll = (owner: PointerAlliance) => {
    for (let item = 1; item <= items.length; item++) endState.onChange(pointerOwnerKey(endState.fieldKey, item), owner);
    if (selected === null) setSelected(1);
  };

  return (
    <div ref={rootRef} className={cn("glass-card @container flex flex-col gap-3 p-4", disabled && "opacity-60")} role="group" aria-label={label} data-testid="field-map-end">
      <div className="flex items-baseline justify-between gap-3">
        <div className="text-sm font-semibold">{label}</div>
        <div className="text-xs text-[var(--muted-foreground)]">Seen from: {seatLabel}</div>
      </div>

      <FieldMapDrawing
        items={items}
        landmarks={landmarks}
        seat={seat}
        owners={owners}
        selected={selected}
        onSelect={setSelected}
        itemLabel={itemLabel}
        label={`${label}, seen from the ${seatLabel.toLowerCase()}`}
        className="mx-auto w-full max-w-72"
      />

      <div role="group" aria-label={`Every ${itemLabel.toLowerCase()}'s owner`} className="grid grid-cols-2 gap-2">
        {OWNERS.filter((o): o is (typeof OWNERS)[number] & { id: PointerAlliance } => o.id !== "").map((o) => (
          <button
            key={o.id}
            type="button"
            disabled={disabled}
            onClick={() => setAll(o.id)}
            data-testid={`end-all-${o.id}`}
            className={cn("min-h-11 rounded-xl border px-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60", o.on)}
          >
            All {o.label}
          </button>
        ))}
      </div>

      <p className="-mt-1 text-xs text-[var(--muted-foreground)]">Owner: the color of the top-most nectar.</p>

      {narrow && <PickRow itemLabel={itemLabel} count={items.length} selected={selected} showAll={showAll} onShowAll={setShowAll} />}

      <div className={cn("grid grid-cols-1 gap-3 @xl:grid-cols-2", onlyPicked && selected === null && "hidden")}>
        {items.map((_, i) => {
          const item = i + 1;
          const own = owners[i];
          if (!own || (onlyPicked && selected !== item)) return null;
          return (
            <ItemCard key={item} item={item} selected={selected === item} onPick={setSelected}>
              <div className="text-sm font-semibold">
                {itemLabel} {item}
              </div>
              <EndRecord item={item} itemLabel={itemLabel} own={own} endState={endState} disabled={disabled} ownerHint={false} onAnswer={(a) => answered(item, a)} />
            </ItemCard>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Where the scout sits (a device preference): picked once in Pre-Match, the field map turns to match. T-301: with the form's map, a small preview turned
 * to the chosen seat ("You" at the bottom), so a scout who finds the words confusing can check the choice.
 */
export function SeatPicker({
  seat,
  onChange,
  preview,
}: {
  seat: Seat;
  onChange: (seat: Seat) => void;
  preview?: { items: readonly MapPoint[]; landmarks?: readonly MapLandmark[] } | null;
}) {
  const seatLabel = SEATS.find((s) => s.id === seat)?.label ?? "";
  return (
    <div className="glass-card @container flex flex-col gap-2 p-3" data-testid="seat-picker">
      <div className="text-sm font-semibold">
        Where are you sitting?
        <span className="block text-xs font-normal text-[var(--muted-foreground)]">The field map turns so your side is at the bottom. This device remembers it.</span>
      </div>
      {/* the preview sits beside the seats, or under them in a narrow card (a phone, the practice form column) so the seat names keep their room */}
      <div className="flex flex-col items-center gap-3 @md:flex-row">
      <div role="radiogroup" aria-label="Where are you sitting?" className="grid w-full flex-1 grid-cols-2 gap-2">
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
      {preview && preview.items.length > 0 && (
        <div className="shrink-0" data-testid="seat-preview">
          <FieldMapDrawing items={preview.items} landmarks={preview.landmarks} seat={seat} label={`Field preview, seen from the ${seatLabel.toLowerCase()}`} you className="h-24 w-24 @md:h-28 @md:w-28" />
        </div>
      )}
      </div>
    </div>
  );
}
