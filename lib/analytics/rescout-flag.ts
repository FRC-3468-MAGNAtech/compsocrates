import type { AutoFlag } from "@/lib/scout-entries";

// T-099: the auto flag a failed re-scout similarity check puts on the live entries of the alliance. It is DERIVED when entries are read (nothing is stored for it),
// like the other auto flags; only its dismissal is stored, in `scoutingFlagStates`, by the existing "Dismiss Auto Flags" button. Kept free of heavy imports so
// the analytics selection code can read it.

export const RESCOUT_FLAG_ID = "rescout-check-failed";

export const RESCOUT_FLAG_TITLE = "Re-scout check failed";
export const RESCOUT_FLAG_EXPLANATION =
  "The re-scout of this alliance was not similar enough to the live scouting, so the scouts may be skewing data. The match is left out of stats until a later re-scout passes or an admin dismisses this flag.";

/** True for a live, un-dismissed re-scout flag: the entry is left out of stats (as if excluded by hand), without any stored change. */
export const isRescoutExcluded = (entry: { autoFlags: readonly Pick<AutoFlag, "ruleId" | "dismissed">[] }): boolean =>
  entry.autoFlags.some((f) => f.ruleId === RESCOUT_FLAG_ID && !f.dismissed);
