import type { MatchType } from "@/lib/events/types";

// T-320: the match levels a program plays at events. A program with no practice matches at competitions (`ProgramEventRules.practiceMatches` false) never
// shows the Practice level. Pure.

export const ALL_MATCH_TYPES: readonly MatchType[] = ["Practice", "Qualification", "Playoff"];

/** The levels shown for a program, in order. */
export function matchTypesFor(rules: { practiceMatches: boolean }): MatchType[] {
  return ALL_MATCH_TYPES.filter((t) => rules.practiceMatches || t !== "Practice");
}

/** Keeps the options of a level list that the program plays (`type` reads an option's level). */
export function keepPlayedTypes<T>(options: readonly T[], rules: { practiceMatches: boolean }, type: (option: T) => MatchType | string): T[] {
  return options.filter((o) => rules.practiceMatches || type(o) !== "Practice");
}
