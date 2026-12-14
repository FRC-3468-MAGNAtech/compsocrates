import type { BracketMatch, BracketStructure, EventMatch } from "@/lib/events/types";

// T-365: the playoff bracket shapes, by number of alliances. Pure.
// The 8-alliance shape is the one Match Scout always drew. The 2-, 4- and 6-alliance shapes are copied from the second program's Competition Manual (2026-2027, section 13.7,
// Tables 13-3 to 13-5): match numbers, which alliances or earlier winners and losers play, and red and blue. A program whose events choose the bracket size from the
// number of teams (`ProgramEventRules.playoffAlliances`) gets the right one; a program with no rule always gets 8.

export type BracketSize = 2 | 4 | 6 | 8;
export type BracketSide = "upper" | "lower" | "finals";

export type BracketSlot = {
  /** "M5": the playoff match number. */
  id: string;
  /** The match number it shows (the API's playoff match number). */
  number: number;
  col: number;
  row: number;
  side: BracketSide;
  redPlaceholder: string;
  bluePlaceholder: string;
  /** Played only if needed. */
  ghost?: boolean;
};

export type BracketLayout = { size: BracketSize; slots: BracketSlot[]; edges: [string, string][]; columns: string[]; note: string };

const slot = (number: number, col: number, row: number, side: BracketSide, red: string, blue: string, ghost = false): BracketSlot => ({
  id: `M${number}`,
  number,
  col,
  row,
  side,
  redPlaceholder: red,
  bluePlaceholder: blue,
  ...(ghost ? { ghost } : {}),
});

const A = (n: number) => `Alliance ${n}`;
const W = (n: number) => `Winner M${n}`;
const L = (n: number) => `Loser M${n}`;

const EIGHT: BracketLayout = {
  size: 8,
  columns: ["Round 1", "Round 2", "Round 3", "Round 4", "Round 5", "Finals"],
  slots: [
    slot(1, 0, 0, "upper", A(1), A(8)),
    slot(2, 0, 1, "upper", A(4), A(5)),
    slot(3, 0, 2, "upper", A(2), A(7)),
    slot(4, 0, 3, "upper", A(3), A(6)),
    slot(7, 1, 0.5, "upper", W(1), W(2)),
    slot(8, 1, 2.5, "upper", W(3), W(4)),
    slot(5, 1, 4.5, "lower", L(1), L(2)),
    slot(6, 1, 6.5, "lower", L(3), L(4)),
    slot(10, 2, 2.75, "lower", L(8), W(5)),
    slot(9, 2, 4.25, "lower", L(7), W(6)),
    slot(11, 3, 1.5, "upper", W(7), W(8)),
    slot(12, 3, 3.5, "lower", W(10), W(9)),
    slot(13, 4, 2.5, "lower", L(11), W(12)),
    slot(14, 5, 2, "finals", W(11), W(13)),
    slot(15, 5, 3.4, "finals", L(14), W(14), true),
  ],
  edges: [
    ["M1", "M7"], ["M1", "M5"], ["M2", "M7"], ["M2", "M5"], ["M3", "M8"], ["M3", "M6"], ["M4", "M8"], ["M4", "M6"],
    ["M7", "M11"], ["M7", "M9"], ["M8", "M11"], ["M8", "M10"], ["M5", "M10"], ["M6", "M9"], ["M9", "M12"], ["M10", "M12"],
    ["M11", "M13"], ["M11", "M14"], ["M12", "M13"], ["M13", "M14"], ["M14", "M15"],
  ],
  note: "If the winner of M13 also wins M14, one additional match (M15) decides the final.",
};

// Table 13-5: 6 alliances. Alliances 1 and 2 wait for Round 2.
const SIX: BracketLayout = {
  size: 6,
  columns: ["Round 1", "Round 2", "Round 3", "Round 4", "Round 5", "Finals"],
  slots: [
    slot(1, 0, 0.5, "upper", A(4), A(5)),
    slot(2, 0, 2.5, "upper", A(3), A(6)),
    slot(3, 1, 0, "upper", A(1), W(1)),
    slot(4, 1, 2, "upper", A(2), W(2)),
    slot(5, 2, 4.5, "lower", L(3), L(2)),
    slot(6, 2, 5.75, "lower", L(4), L(1)),
    slot(7, 3, 1, "upper", W(3), W(4)),
    slot(8, 3, 5.1, "lower", W(6), W(5)),
    slot(9, 4, 3.5, "lower", L(7), W(8)),
    slot(10, 5, 1.5, "finals", W(7), W(9)),
    slot(11, 5, 2.9, "finals", W(7), W(9), true),
  ],
  edges: [
    ["M1", "M3"], ["M1", "M6"], ["M2", "M4"], ["M2", "M5"], ["M3", "M7"], ["M3", "M5"], ["M4", "M7"], ["M4", "M6"],
    ["M5", "M8"], ["M6", "M8"], ["M7", "M10"], ["M7", "M9"], ["M8", "M9"], ["M9", "M10"], ["M10", "M11"],
  ],
  note: "If the winner of M9 also wins M10, one additional match (M11) decides the final.",
};

// Table 13-4: 4 alliances.
const FOUR: BracketLayout = {
  size: 4,
  columns: ["Round 1", "Round 2", "Round 3", "Finals"],
  slots: [
    slot(1, 0, 0, "upper", A(1), A(4)),
    slot(2, 0, 1, "upper", A(2), A(3)),
    slot(4, 1, 0.5, "upper", W(1), W(2)),
    slot(3, 1, 2.75, "lower", L(1), L(2)),
    slot(5, 2, 2.25, "lower", L(4), W(3)),
    slot(6, 3, 1, "finals", W(4), W(5)),
    slot(7, 3, 2.4, "finals", W(4), W(5), true),
  ],
  edges: [["M1", "M4"], ["M1", "M3"], ["M2", "M4"], ["M2", "M3"], ["M3", "M5"], ["M4", "M5"], ["M4", "M6"], ["M5", "M6"], ["M6", "M7"]],
  note: "If the winner of M5 also wins M6, one additional match (M7) decides the final.",
};

// Table 13-3: 2 alliances play the Finals only, best of three.
const TWO: BracketLayout = {
  size: 2,
  columns: ["Finals"],
  slots: [slot(1, 0, 0, "finals", A(1), A(2)), slot(2, 0, 1.2, "finals", A(1), A(2)), slot(3, 0, 2.4, "finals", A(1), A(2), true)],
  edges: [],
  note: "The Finals are best of three: M3 is played only if needed.",
};

export const BRACKET_LAYOUTS: Record<BracketSize, BracketLayout> = { 2: TWO, 4: FOUR, 6: SIX, 8: EIGHT };

/** A program's rule for the bracket size: the most teams for each size, smallest first (the competition manual's Table 13-2). */
export type PlayoffAllianceRule = readonly { maxTeams: number; alliances: BracketSize }[];

/**
 * The bracket size for an event: with no rule, 8. With a rule, from the number of teams that played Qualification matches (null while unknown: 8 until it is known,
 * the bracket the page always showed).
 */
export function bracketSizeFor(rule: PlayoffAllianceRule | undefined, qualificationTeams: number | null): BracketSize {
  if (!rule || rule.length === 0 || qualificationTeams === null || qualificationTeams <= 0) return 8;
  return rule.find((r) => qualificationTeams <= r.maxTeams)?.alliances ?? rule[rule.length - 1].alliances;
}

/** The teams that played (or are scheduled in) Qualification matches. */
export const qualificationTeamCount = (matches: readonly EventMatch[]): number => new Set(matches.flatMap((m) => [...m.redTeams, ...m.blueTeams])).size;

/** Every playoff match in a bracket answer, whatever shape the API's descriptions gave it. */
export function bracketMatches(bracket: BracketStructure | null): EventMatch[] {
  if (!bracket) return [];
  if (bracket.format === "unknown") return bracket.matches;
  const all: BracketMatch[] = [...bracket.upperBracket.flatMap((r) => r.matches), ...bracket.lowerBracket.flatMap((r) => r.matches), ...bracket.finals];
  return all.flatMap((m) => (m.match ? [m.match] : []));
}

/** A played match's winner (null for a tie or no score). */
export function winnerOf(match: EventMatch): "red" | "blue" | null {
  if (!match.played || match.redScore === null || match.blueScore === null || match.redScore === match.blueScore) return null;
  return match.redScore > match.blueScore ? "red" : "blue";
}

/**
 * Puts each playoff match in the slot with its number (the API numbers playoff matches as the manual does). Matches with no slot (an extra Finals game) are
 * returned apart so they can still be picked.
 */
export function slotsByNumber(layout: BracketLayout, matches: readonly EventMatch[]): { slots: Record<string, BracketMatch>; extra: EventMatch[] } {
  const byNumber = new Map(layout.slots.map((s) => [s.number, s.id]));
  const slots: Record<string, BracketMatch> = {};
  const extra: EventMatch[] = [];
  for (const m of [...matches].sort((a, b) => a.matchNumber - b.matchNumber)) {
    const id = byNumber.get(m.matchNumber);
    if (!id || slots[id]) {
      extra.push(m);
      continue;
    }
    slots[id] = {
      label: id,
      match: m,
      red: m.redTeams.length > 0 ? { seed: null, teams: m.redTeams } : null,
      blue: m.blueTeams.length > 0 ? { seed: null, teams: m.blueTeams } : null,
      winner: winnerOf(m),
    };
  }
  return { slots, extra };
}
