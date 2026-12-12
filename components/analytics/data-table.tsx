"use client";

import { useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, ArrowUpDown, Settings2, Trash2 } from "lucide-react";
import type { AnalyticsColumn, GameSchema } from "@/lib/analytics/game-schema";
import type { AccuracyStatus, ScoutEntry } from "@/lib/scout-entries";
import { cn } from "@/lib/utils";
import { CommentCell } from "@/components/analytics/comment-cell";
import { AccuracyCell } from "@/components/analytics/accuracy-cell";
import { Badge } from "@/components/ui/badge";
import { OUR_TEAM_ROW_CLASS, OurTeamTag } from "@/components/analytics/team-bits";
import { useIsOurTeam } from "@/lib/our-team";
import { columnCanGrow, fitColumnWidth } from "@/lib/analytics/table-text";
import { SessionIdCell } from "@/components/analytics/session-id-cell";
import { EventName } from "@/components/events/event-name";
import { PHONE_QUERY, useMediaQuery } from "@/lib/use-media-query";

export type SortState = { key: string; direction: "asc" | "desc" };

const HEADER_ROW_HEIGHT = 32;
const ROW_MIN_HEIGHT = 52;

/** A column's flex box: its px width is the minimum, and a free-text column may grow into spare room (grown by its width, so the proportions hold). */
function cellSize(width: number, canGrow: boolean): React.CSSProperties {
  return { flex: `${canGrow ? width : 0} 0 ${width}px`, minWidth: width };
}

const SCRIPT_STATUS_LABEL: Record<AccuracyStatus, string> = {
  complete: "Complete",
  "needs-robots": "Needs Robots",
  "awaiting-results": "Awaiting Results",
  "not-applicable": "-",
};

/**
 * T-223: a row is shown as excluded (struck through and dimmed, as in the old app) when it is left out of the stats for ANY reason: the entry itself, its
 * practice session, or a failed re-scout check. Analytics rows carry that as `isExcluded` (lib/analytics/entries.ts); a plain entry has only `excluded`.
 */
export function rowExcluded(entry: ScoutEntry & { isExcluded?: boolean }): boolean {
  return entry.excluded || entry.isExcluded === true;
}

function groupConsecutive(columns: AnalyticsColumn[], keyFn: (c: AnalyticsColumn) => string) {
  const groups: { key: string; span: number; startIndex: number }[] = [];
  columns.forEach((c, i) => {
    const k = keyFn(c);
    const last = groups[groups.length - 1];
    if (last && last.key === k) last.span++;
    else groups.push({ key: k, span: 1, startIndex: i });
  });
  return groups;
}

export function AnalyticsDataTable({
  schema,
  entries,
  hideNames,
  nameMap,
  autoExpandNotes,
  sort,
  onSortChange,
  onOpenConfig,
  onDelete,
}: {
  schema: GameSchema;
  entries: ScoutEntry[];
  hideNames: boolean;
  nameMap: Map<string, string>;
  autoExpandNotes: boolean;
  sort: SortState;
  onSortChange: (s: SortState) => void;
  /** P30: omitted = no Config button (only admins flag and exclude the new forms' entries). */
  onOpenConfig?: (entry: ScoutEntry) => void;
  /** Omitted = no Delete button (admins only). */
  onDelete?: (entry: ScoutEntry) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // T-053: every column is at least as wide as its header label needs (widths feed the sticky offsets, so they are fitted once, here).
  // T-297: on a phone no column is pinned (the screen is too narrow for them to stay put).
  const phone = useMediaQuery(PHONE_QUERY);
  const columns = useMemo(
    () => schema.columns.map((c) => ({ ...c, sticky: c.sticky && !phone, width: fitColumnWidth(c.width, c.label, !!c.sortable) })),
    [schema.columns, phone]
  );
  const isOurs = useIsOurTeam();

  const { leftOffsets, totalWidth } = useMemo(() => {
    let cumulative = 0;
    const offsets = columns.map((c) => {
      const left = c.sticky ? cumulative : 0;
      if (c.sticky) cumulative += c.width;
      return left;
    });
    return { leftOffsets: offsets, totalWidth: columns.reduce((sum, c) => sum + c.width, 0) };
  }, [columns]);

  const phaseGroups = useMemo(() => groupConsecutive(columns, (c) => c.phase), [columns]);
  const categoryGroups = useMemo(() => groupConsecutive(columns, (c) => `${c.phase}::${c.category}`), [columns]);

  const groupBox = (group: { startIndex: number; span: number }) => {
    const left = leftOffsets[group.startIndex];
    const width = columns.slice(group.startIndex, group.startIndex + group.span).reduce((s, c) => s + c.width, 0);
    const members = columns.slice(group.startIndex, group.startIndex + group.span);
    const sticky = members.every((c) => c.sticky);
    // A group grows by what its columns grow (same proportions as the cells below), so the header tiers stay aligned with the columns.
    const grow = members.reduce((s, c) => s + (columnCanGrow(c.type, c.sticky) ? c.width : 0), 0);
    return { left, width, grow, sticky };
  };

  // TanStack Virtual returns functions the React Compiler cannot memoize; the compiler skips this component, which is fine here.
  // eslint-disable-next-line react-hooks/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_MIN_HEIGHT,
    overscan: 8,
  });

  if (entries.length === 0) {
    return (
      <div className="glass-card flex flex-col items-center gap-2 p-12 text-center text-sm text-[var(--muted-foreground)]">
        No entries match the current search.
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      className="table-shell relative max-h-[70vh] overflow-auto rounded-2xl"
      style={{ scrollbarGutter: "stable" }}
    >
      <div style={{ minWidth: totalWidth, width: "100%", position: "relative" }}>
        {/* 3-tier sticky header */}
        <div className="table-head-shadow sticky top-0 z-30">
          <div className="flex" style={{ minHeight: HEADER_ROW_HEIGHT }}>
            {phaseGroups.map((g) => {
              const box = groupBox(g);
              return (
                <HeaderCell key={`phase-${g.startIndex}`} {...box}>
                  {g.key}
                </HeaderCell>
              );
            })}
          </div>
          <div className="flex" style={{ minHeight: HEADER_ROW_HEIGHT }}>
            {categoryGroups.map((g) => {
              const box = groupBox(g);
              return (
                <HeaderCell key={`cat-${g.startIndex}`} {...box} muted>
                  {columns[g.startIndex].category}
                </HeaderCell>
              );
            })}
          </div>
          <div className="flex" style={{ minHeight: HEADER_ROW_HEIGHT }}>
            {columns.map((col, i) => (
              <div
                key={col.key}
                className={cn(
                  // The cell stretches to the row, and the row to the tallest wrapped label: no fixed height, so text never spills out (T-003, T-053).
                  "table-head-cell flex shrink-0 items-center justify-center border-b border-r border-[var(--glass-border)] px-3 py-1.5 text-center [overflow-wrap:anywhere]",
                  col.sticky && "sticky"
                )}
                // A pinned header cell only needs its left offset: the three header rows sit in one sticky block, so a per-cell `top` is not needed (and would leave a gap once a row grows).
                style={{
                  ...cellSize(col.width, columnCanGrow(col.type, col.sticky)),
                  left: col.sticky ? leftOffsets[i] : undefined,
                  zIndex: col.sticky ? 40 : 30,
                  position: col.sticky ? "sticky" : "relative",
                }}
              >
                {col.sortable ? (
                  <button
                    type="button"
                    onClick={() =>
                      onSortChange({
                        key: col.key,
                        direction: sort.key === col.key && sort.direction === "asc" ? "desc" : "asc",
                      })
                    }
                    className="flex items-center justify-center gap-1 text-center text-xs font-medium leading-tight text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                  >
                    {col.label}
                    {sort.key === col.key ? (
                      sort.direction === "asc" ? (
                        <ArrowUp className="h-3 w-3" />
                      ) : (
                        <ArrowDown className="h-3 w-3" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3 w-3 opacity-40" />
                    )}
                  </button>
                ) : (
                  <span className="text-xs font-medium leading-tight text-[var(--muted-foreground)]">{col.label}</span>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Virtualized body */}
        <div style={{ height: rowVirtualizer.getTotalSize(), position: "relative" }}>
          {rowVirtualizer.getVirtualItems().map((virtualRow) => {
            const entry = entries[virtualRow.index];
            const excluded = rowExcluded(entry);
            return (
              <div
                key={entry.id}
                ref={rowVirtualizer.measureElement}
                data-index={virtualRow.index}
                data-testid="analytics-row"
                data-entry={entry.id}
                data-team={entry.teamNumber}
                data-excluded={excluded ? "true" : undefined}
                title={excluded ? "Excluded from stats" : undefined}
                style={{ position: "absolute", top: 0, left: 0, width: "100%", transform: `translateY(${virtualRow.start}px)` }}
                className={cn(
                  "flex border-b border-[var(--glass-border)] transition-colors hover:bg-white/5",
                  isOurs(entry.teamNumber) && OUR_TEAM_ROW_CLASS,
                  excluded && "opacity-60"
                )}
              >
                {columns.map((col, i) => (
                  <div
                    key={col.key}
                    className={cn(
                      // One font (the app's) in every cell; text wraps inside its own column and never spills into the next one.
                      "flex shrink-0 items-center px-3 py-2.5 text-sm tabular-nums",
                      col.type !== "actions" && "min-w-0 overflow-hidden [overflow-wrap:anywhere]",
                      col.sticky && "table-pinned-cell sticky z-20",
                      excluded && col.type !== "actions" && "line-through"
                    )}
                    style={{ ...cellSize(col.width, columnCanGrow(col.type, col.sticky)), left: col.sticky ? leftOffsets[i] : undefined, minHeight: ROW_MIN_HEIGHT }}
                  >
                    <Cell
                      col={col}
                      entry={entry}
                      isOurs={isOurs(entry.teamNumber)}
                      hideNames={hideNames}
                      nameMap={nameMap}
                      autoExpandNotes={autoExpandNotes}
                      onOpenConfig={onOpenConfig}
                      onDelete={onDelete}
                    />
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function HeaderCell({
  left,
  width,
  grow,
  sticky,
  muted,
  children,
}: {
  left: number;
  width: number;
  grow: number;
  sticky: boolean;
  muted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "table-head-cell flex shrink-0 items-center justify-center border-b border-r border-[var(--glass-border)] px-3 py-1.5 text-center text-xs font-semibold uppercase leading-tight tracking-wide [overflow-wrap:anywhere]",
        muted && "font-medium normal-case tracking-normal text-[var(--muted-foreground)]"
      )}
      style={{ flex: `${grow} 0 ${width}px`, minWidth: width, left: sticky ? left : undefined, zIndex: sticky ? 40 : 30, position: sticky ? "sticky" : "relative" }}
    >
      {children}
    </div>
  );
}

function Cell({
  col,
  entry,
  isOurs,
  hideNames,
  nameMap,
  autoExpandNotes,
  onOpenConfig,
  onDelete,
}: {
  col: AnalyticsColumn;
  entry: ScoutEntry;
  isOurs: boolean;
  hideNames: boolean;
  nameMap: Map<string, string>;
  autoExpandNotes: boolean;
  /** P30: omitted = no Config button (only admins flag and exclude the new forms' entries). */
  onOpenConfig?: (entry: ScoutEntry) => void;
  /** Omitted = no Delete button (admins only). */
  onDelete?: (entry: ScoutEntry) => void;
}) {
  switch (col.type) {
    case "scoutName": {
      const real = col.getValue(entry) as string;
      return <span>{hideNames ? nameMap.get(real) ?? real : real}</span>;
    }
    case "boolean": {
      const value = col.getValue(entry) as boolean | null;
      // P21: null = this entry's form doesn't have the field (mixed forms in one table)
      if (value === null) return <span className="text-[var(--muted-foreground)]">—</span>;
      return (
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-xs font-medium",
            value ? "bg-emerald-500/15 text-emerald-300" : "text-[var(--muted-foreground)]"
          )}
        >
          {value ? "Y" : "N"}
        </span>
      );
    }
    case "count":
    case "score": {
      const value = col.getValue(entry) as number | null;
      if (value === null || value === undefined) return <span className="text-[var(--muted-foreground)]">—</span>;
      return <span className={value === 0 ? "text-[var(--muted-foreground)]" : "font-medium"}>{value}</span>;
    }
    case "comments":
      return <CommentCell text={entry.comments} forceExpanded={autoExpandNotes} />;
    case "notes":
      // P27: the sticky notes, joined with " | ", collapsed to one line with click-to-expand like Comments
      return <CommentCell text={String(col.getValue(entry) ?? "")} forceExpanded={autoExpandNotes} />;
    case "photos": {
      // P27: a few thumbnails (each opens the photo in a new tab) and a +N for the rest
      const urls = String(col.getValue(entry) ?? "").split(" | ").filter(Boolean);
      if (urls.length === 0) return <span className="text-[var(--muted-foreground)]">—</span>;
      return (
        <span className="flex items-center gap-1" data-testid="photos-cell">
          {urls.slice(0, 3).map((url, i) => (
            <a key={url} href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open photo ${i + 1} of ${urls.length}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a Vercel Blob URL on a host we do not configure for next/image */}
              <img src={url} alt="" loading="lazy" className="h-9 w-9 rounded-lg object-cover" />
            </a>
          ))}
          {urls.length > 3 && <span className="text-xs text-[var(--muted-foreground)]">+{urls.length - 3}</span>}
        </span>
      );
    }
    case "accuracy":
      return <AccuracyCell accuracy={entry.accuracy} />;
    case "scriptStatus":
      return <span className="text-[var(--muted-foreground)]">{SCRIPT_STATUS_LABEL[entry.accuracy?.status ?? "not-applicable"]}</span>;
    case "team":
      // Our team gets the shared "Us" tag. T-271: the number and the tag each stay on one line (the column grows instead of squeezing them).
      return (
        <span className="flex items-center gap-2 whitespace-nowrap" data-testid="team-cell">
          <span className="shrink-0">{String(col.getValue(entry) ?? "")}</span>
          {isOurs && <OurTeamTag className="shrink-0 whitespace-nowrap" />}
        </span>
      );
    case "event": {
      // T-267: the event's name, not its code.
      const code = String(col.getValue(entry) ?? "");
      if (!code) return <span className="text-[var(--muted-foreground)]">—</span>;
      return (
        <span className="block min-w-0 truncate" title={code}>
          <EventName eventKey={code} />
        </span>
      );
    }
    case "text":
      return <span className="min-w-0">{String(col.getValue(entry) ?? "")}</span>;
    case "id":
      return <SessionIdCell value={String(col.getValue(entry) ?? "")} />;
    case "badge":
      return <Badge className={cn("max-w-full whitespace-nowrap text-[10px]", col.getBadgeClassName?.(entry))}><span className="truncate">{String(col.getValue(entry) ?? "")}</span></Badge>;
    case "actions": {
      const activeFlagCount = entry.autoFlags.filter((f) => !f.dismissed).length + entry.manualFlags.length;
      const hasManual = entry.manualFlags.length > 0;
      const hasAuto = entry.autoFlags.some((f) => !f.dismissed);
      return (
        <div className="flex items-center gap-2">
          {onOpenConfig && (
          <button
            type="button"
            onClick={() => onOpenConfig(entry)}
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              hasManual
                ? "border-red-400/40 bg-red-500/10 text-red-200"
                : hasAuto
                  ? "border-amber-400/40 bg-amber-500/10 text-amber-200"
                  : "border-[var(--glass-border)] text-[var(--muted-foreground)] hover:bg-white/8"
            )}
          >
            <Settings2 className="h-3.5 w-3.5" /> Config{activeFlagCount > 0 ? ` (${activeFlagCount})` : ""}
          </button>
          )}
          {onDelete && (
          <button
            type="button"
            onClick={() => onDelete(entry)}
            className="flex h-7 w-7 items-center justify-center rounded-full text-red-300 hover:bg-red-500/15"
            aria-label="Delete entry"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          )}
        </div>
      );
    }
    default:
      return <span>{String(col.getValue(entry) ?? "")}</span>;
  }
}
