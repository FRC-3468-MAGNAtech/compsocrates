"use client";

import { useMemo } from "react";
import { AlertTriangle, Trophy } from "lucide-react";
import { useEventQuery } from "@/lib/events/use-event-query";
import { getPlayoffBracket } from "@/lib/events/actions";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { getMatchesForEvent } from "@/lib/events/matches-client";
import { BRACKET_LAYOUTS, bracketMatches, bracketSizeFor, qualificationTeamCount, slotsByNumber, type BracketSlot } from "@/lib/events/playoff-brackets";
import { scopedKey } from "@/lib/program/paths";
import type { BracketMatch, BracketStructure, EventMatch } from "@/lib/events/types";
import { cn } from "@/lib/utils";

// T-365: the bracket shape comes from `lib/events/playoff-brackets.ts`: 8 alliances (the shape this page always drew), or for a program whose events
// size the bracket by team count (`ProgramEventRules.playoffAlliances`), 2, 4 or 6 alliances from the competition manual. Positions are a logical grid, so
// the bracket always renders its full scaffold even before any playoff data exists ("show placeholders until resolved").
type Slot = BracketSlot;

const COL_WIDTH = 190;
const ROW_HEIGHT = 56;
const BOX_WIDTH = 158;
const BOX_HEIGHT = 48;
// Left gutter for the rotated "Upper/Lower Bracket" labels, and a header row
// for the Round 1-5/Finals column labels — matching the reference layout.
const GUTTER_WIDTH = 34;
const HEADER_HEIGHT = 30;

function slotPixel(slot: Slot) {
  return { x: slot.col * COL_WIDTH + GUTTER_WIDTH, y: slot.row * ROW_HEIGHT + HEADER_HEIGHT };
}

type SlotMatchMap = Partial<Record<string, BracketMatch>>;

function mapBracketToSlots(bracket: BracketStructure | null): { slots: SlotMatchMap; unrecognizedCount: number } {
  if (!bracket || bracket.format !== "double-elim-8") {
    return { slots: {}, unrecognizedCount: bracket?.format === "unknown" ? bracket.matches.length : 0 };
  }
  const { upperBracket, lowerBracket, finals } = bracket;
  const upper = (round: number) => upperBracket.find((r) => r.round === round)?.matches ?? [];
  const lower = (round: number) => lowerBracket.find((r) => r.round === round)?.matches ?? [];

  const slots: SlotMatchMap = {};
  const assign = (id: string, match: BracketMatch | undefined) => {
    if (match) slots[id] = match;
  };
  const [m1, m2, m3, m4] = upper(1);
  assign("M1", m1);
  assign("M2", m2);
  assign("M3", m3);
  assign("M4", m4);
  const [m7, m8] = upper(2);
  assign("M7", m7);
  assign("M8", m8);
  assign("M11", upper(4)[0]);
  const [m5, m6] = lower(2);
  assign("M5", m5);
  assign("M6", m6);
  const [m9, m10] = lower(3);
  assign("M9", m9);
  assign("M10", m10);
  assign("M12", lower(4)[0]);
  assign("M13", lower(5)[0]);
  assign("M14", finals[0]);
  assign("M15", finals[1]);

  return { slots, unrecognizedCount: 0 };
}

export function BracketPicker({
  eventCode,
  season,
  onSelect,
}: {
  eventCode: string;
  season: number;
  onSelect: (match: EventMatch) => void;
}) {
  const program = useProgram();
  const rule = useProgramConfig().event.playoffAlliances;
  const bracketQuery = useEventQuery(scopedKey(program, `bracket:${eventCode}:${season}`), () => getPlayoffBracket(eventCode, season, program));
  // T-365: a program that sizes the bracket by team count needs the Qualification teams (the same cached query as the Qualification tab). Without a rule the key is its own, so the empty answer never lands in that tab's cache.
  const qualQuery = useEventQuery(scopedKey(program, rule ? `matches:${eventCode}:${season}:Qualification` : `bracket-no-size:${eventCode}:${season}`), () => (rule ? getMatchesForEvent(eventCode, "Qualification", season, program) : Promise.resolve({ ok: true as const, data: [] as EventMatch[] })));
  const qualTeams = rule && qualQuery.status === "success" ? qualificationTeamCount(qualQuery.data ?? []) : null;
  const layout = BRACKET_LAYOUTS[bracketSizeFor(rule, qualTeams)];
  const SLOTS = layout.slots;
  const EDGES = layout.edges;
  const COLUMN_LABELS = layout.columns;

  const { slots, unrecognizedCount, extra } = useMemo(() => {
    // The 8-alliance shape keeps its round-by-round reading of the API's descriptions; a program with a size rule places matches by their playoff number.
    if (rule) {
      const placed = slotsByNumber(layout, bracketMatches(bracketQuery.data));
      return { slots: placed.slots as SlotMatchMap, unrecognizedCount: 0, extra: placed.extra };
    }
    return { ...mapBracketToSlots(bracketQuery.data), extra: [] as EventMatch[] };
  }, [rule, layout, bracketQuery.data]);

  const width = (Math.max(...SLOTS.map((s) => s.col)) + 1) * COL_WIDTH + GUTTER_WIDTH + 24;
  const height = (Math.max(...SLOTS.map((s) => s.row)) + 1) * ROW_HEIGHT + BOX_HEIGHT + HEADER_HEIGHT;

  const upperRows = SLOTS.filter((s) => s.side === "upper").map((s) => s.row);
  // The "Lower Bracket" label sits beside the lower matches of the left-most lower column (the rest of the lower bracket climbs toward the finals).
  const lowerSlots = SLOTS.filter((s) => s.side === "lower");
  const lowerLeftCol = Math.min(...lowerSlots.map((s) => s.col));
  const lowerLeftRows = lowerSlots.filter((s) => s.col === lowerLeftCol).map((s) => s.row);
  const firstFinal = SLOTS.find((s) => s.side === "finals")!;

  if (bracketQuery.status === "loading") {
    return <div className="glass-card p-6 text-center text-sm text-[var(--muted-foreground)]">Loading bracket…</div>;
  }
  if (bracketQuery.status === "error") {
    return (
      <div className="glass-card flex flex-col items-center gap-2 p-6 text-center text-sm text-[var(--muted-foreground)]">
        Couldn&apos;t load the playoff bracket &mdash; {bracketQuery.error?.message}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {unrecognizedCount > 0 && (
        <div className="glass-card flex items-center gap-2 p-3 text-xs text-amber-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          This event has {unrecognizedCount} playoff match{unrecognizedCount === 1 ? "" : "es"} that don&apos;t match
          the expected 8-alliance bracket shape &mdash; showing an empty scaffold instead of guessing.
        </div>
      )}
      <div className="overflow-x-auto rounded-2xl border border-[var(--glass-border)] bg-black/10 p-3">
        <div className="relative" style={{ width, height }}>
          {COLUMN_LABELS.map((label, col) => (
            <div
              key={label}
              style={{ position: "absolute", left: col * COL_WIDTH + GUTTER_WIDTH, top: 0, width: BOX_WIDTH, height: HEADER_HEIGHT }}
              className="flex items-center justify-center text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]"
            >
              {label}
            </div>
          ))}
          {upperRows.length > 0 && (
          <div
            style={{
              position: "absolute",
              left: 0,
              top: Math.min(...upperRows) * ROW_HEIGHT + HEADER_HEIGHT - 4,
              width: GUTTER_WIDTH,
              height: (Math.max(...upperRows) - Math.min(...upperRows)) * ROW_HEIGHT + BOX_HEIGHT + 8,
            }}
            className="flex items-center justify-center"
          >
            <span
              style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
              className="text-[10px] font-bold uppercase tracking-wide text-[var(--muted-foreground)]"
            >
              Upper Bracket
            </span>
          </div>
          )}
          {lowerLeftRows.length > 0 && (
          <div
            style={{
              position: "absolute",
              left: 0,
              top: Math.min(...lowerLeftRows) * ROW_HEIGHT + HEADER_HEIGHT - 4,
              width: GUTTER_WIDTH,
              height: (Math.max(...lowerLeftRows) - Math.min(...lowerLeftRows)) * ROW_HEIGHT + BOX_HEIGHT + 8,
            }}
            className="flex items-center justify-center"
          >
            <span
              style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
              className="text-[10px] font-bold uppercase tracking-wide text-[var(--muted-foreground)]"
            >
              Lower Bracket
            </span>
          </div>
          )}
          <Trophy
            className="absolute h-5 w-5 text-[var(--color-secondary)]"
            style={{ left: firstFinal.col * COL_WIDTH + GUTTER_WIDTH + BOX_WIDTH / 2 - 10, top: firstFinal.row * ROW_HEIGHT + HEADER_HEIGHT - 26 }}
          />
          <svg className="pointer-events-none absolute inset-0" width={width} height={height}>
            {EDGES.map(([fromId, toId]) => {
              const from = SLOTS.find((s) => s.id === fromId)!;
              const to = SLOTS.find((s) => s.id === toId)!;
              const fromPx = slotPixel(from);
              const toPx = slotPixel(to);
              const x1 = fromPx.x + BOX_WIDTH;
              const y1 = fromPx.y + BOX_HEIGHT / 2;
              const x2 = toPx.x;
              const y2 = toPx.y + BOX_HEIGHT / 2;
              const xMid = x1 + (COL_WIDTH - BOX_WIDTH) / 2;
              return (
                <path
                  key={`${fromId}-${toId}`}
                  d={`M ${x1} ${y1} L ${xMid} ${y1} L ${xMid} ${y2} L ${x2} ${y2}`}
                  fill="none"
                  stroke="var(--glass-border)"
                  strokeWidth={2}
                  strokeDasharray={to.ghost ? "4 4" : undefined}
                />
              );
            })}
          </svg>
          {SLOTS.map((slot) => (
            <BracketBox key={slot.id} slot={slot} bracketMatch={slots[slot.id]} onSelect={onSelect} />
          ))}
        </div>
      </div>
      <p className="text-center text-xs text-[var(--muted-foreground)]">
        {layout.note}
      </p>
      {extra.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-[var(--muted-foreground)]" data-testid="bracket-extra-matches">
          More playoff matches:
          {extra.map((m) => (
            <button key={m.id} type="button" onClick={() => onSelect(m)} className="min-h-11 rounded-lg border border-[var(--glass-border)] px-3 hover:bg-white/6">
              M{m.matchNumber}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function BracketBox({
  slot,
  bracketMatch,
  onSelect,
}: {
  slot: Slot;
  bracketMatch: BracketMatch | undefined;
  onSelect: (match: EventMatch) => void;
}) {
  const { x, y } = slotPixel(slot);
  const hasRealData = !!bracketMatch?.match;
  const redLabel = bracketMatch?.red?.teams.join(", ") || slot.redPlaceholder;
  const blueLabel = bracketMatch?.blue?.teams.join(", ") || slot.bluePlaceholder;
  const winner = bracketMatch?.winner ?? null;

  return (
    <button
      type="button"
      disabled={!hasRealData}
      onClick={() => bracketMatch?.match && onSelect(bracketMatch.match)}
      style={{ position: "absolute", left: x, top: y, width: BOX_WIDTH, height: BOX_HEIGHT }}
      className={cn(
        "flex flex-col overflow-hidden rounded-xl border text-[11px] font-medium",
        hasRealData
          ? "border-[var(--glass-border)] shadow-md transition-transform hover:scale-[1.04]"
          : "border-dashed border-[var(--glass-border)] opacity-60",
        slot.ghost && "opacity-50"
      )}
    >
      <span className="bg-black/40 px-2 py-0.5 text-left text-[10px] text-[var(--muted-foreground)]">
        {slot.id}
        {slot.ghost && " (if needed)"}
      </span>
      <span
        className={cn(
          "flex flex-1 items-center truncate bg-red-500/20 px-2 text-red-200",
          winner === "red" && "ring-1 ring-inset ring-emerald-400"
        )}
      >
        {redLabel}
      </span>
      <span
        className={cn(
          "flex flex-1 items-center truncate bg-blue-500/20 px-2 text-blue-200",
          winner === "blue" && "ring-1 ring-inset ring-emerald-400"
        )}
      >
        {blueLabel}
      </span>
    </button>
  );
}
