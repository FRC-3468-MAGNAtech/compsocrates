/**
 * The Analytics tables' column sort. T-352 (owner, 2026-12-12): rows that tie on the sorted column (for example the same accuracy) are ordered by
 * match (in match order), then alliance (red, then blue, then unknown), then scout name, whatever the column's direction. A row with no value
 * for the sorted column always goes last. Pure.
 */
import { matchSortValue } from "@/lib/analytics/game-schema";
import type { ScoutEntry } from "@/lib/scout-entries";

type SortColumn<T> = { getValue: (row: T) => unknown; getSortValue?: (row: T) => unknown };
type SortRow = Partial<Pick<ScoutEntry, "matchType" | "matchNumber" | "scoutName">>;

export type TieBreakers<T> = {
  /** The row's alliance, when it is known (a form about an alliance stores it; a match scout entry's comes from the match's teams). */
  allianceOf?: (row: T) => "red" | "blue" | null | undefined;
  /** The name shown for the row's scout (hidden names sort as shown). */
  nameOf?: (row: T) => string;
};

const ALLIANCE_ORDER = { red: 0, blue: 1 } as const;

/** The same comparison the tables always made (plain less-than), on values that are not missing. */
function compareValues(a: unknown, b: unknown): number {
  const x = a as string | number | boolean;
  const y = b as string | number | boolean;
  return x < y ? -1 : x > y ? 1 : 0;
}

export function sortTableRows<T extends SortRow>(rows: readonly T[], col: SortColumn<T>, direction: "asc" | "desc", tie: TieBreakers<T> = {}): T[] {
  const dir = direction === "asc" ? 1 : -1;
  const value = (r: T) => (col.getSortValue ? col.getSortValue(r) : col.getValue(r));
  const match = (r: T) => (r.matchType && typeof r.matchNumber === "number" ? matchSortValue({ matchType: r.matchType, matchNumber: r.matchNumber }) : Number.MAX_SAFE_INTEGER);
  const alliance = (r: T) => {
    const a = tie.allianceOf?.(r);
    return a ? ALLIANCE_ORDER[a] : 2;
  };
  const name = (r: T) => (tie.nameOf ? tie.nameOf(r) : (r.scoutName ?? ""));
  return [...rows].sort((a, b) => {
    const av = value(a);
    const bv = value(b);
    const aMissing = av === null || av === undefined;
    const bMissing = bv === null || bv === undefined;
    if (aMissing !== bMissing) return aMissing ? 1 : -1;
    if (!aMissing) {
      const c = compareValues(av, bv);
      if (c !== 0) return c * dir;
    }
    return match(a) - match(b) || alliance(a) - alliance(b) || name(a).localeCompare(name(b), undefined, { sensitivity: "base" });
  });
}
