import { normalizeEventKey } from "@/config/event";
import { entryMatchId, normalizeAlliance } from "@/lib/analytics/cs-docs";
import { entryGameDoc, type ProgramGamePlugins } from "@/lib/analytics/rescout-docs";
import { groupRescouts, isDeletedRescout, isSubmittedRescout, type GroupComparison, type Rescout, type RescoutAlliance, type RescoutGroup } from "@/lib/analytics/rescouts";
import { normalizeCsMatchId } from "@/data/cs/match-id";
import type { PhaseScore, RescoutDiff } from "@/lib/games/types";
import type { ScoutEntry } from "@/lib/scout-entries";

// Scouted-versus-exemplar comparison (CS app/analytics/accuracy-compare, app/utils/rescoutComparison.ts). The "original" is the live
// scout's entry for a robot in a match; the "exemplar" is the re-scout's practice-session entry. The field-by-field difference is the
// game plugin's `compareToExemplar`. Pure.

const isPracticeSession = (e: Pick<ScoutEntry, "source">): boolean => e.source !== "event";
const entryAlliance = (e: Pick<ScoutEntry, "alliance">) => normalizeAlliance(e.alliance);
const submittedMs = (e: Pick<ScoutEntry, "submittedAt">): number => {
  const ms = Date.parse(e.submittedAt);
  return Number.isFinite(ms) ? ms : 0;
};
const eventKeyOf = (e: Pick<ScoutEntry, "eventCode">): string => normalizeEventKey(e.eventCode);

/** The earliest real-event entry for each robot of one match; entries with no alliance count for either (`includeUnknown`), as in CS's compare page. */
export function originalEntriesForMatch(entries: readonly ScoutEntry[], eventKey: string, matchKey: string, alliance: RescoutAlliance): Map<number, ScoutEntry> {
  const event = normalizeEventKey(eventKey);
  const match = normalizeCsMatchId(matchKey);
  const out = new Map<number, ScoutEntry>();
  for (const entry of entries) {
    if (isPracticeSession(entry) || eventKeyOf(entry) !== event || entryMatchId(entry) !== match) continue;
    const a = entryAlliance(entry);
    if (a !== alliance && a !== null) continue;
    if (entry.teamNumber <= 0) continue;
    const existing = out.get(entry.teamNumber);
    if (!existing || submittedMs(entry) < submittedMs(existing)) out.set(entry.teamNumber, entry);
  }
  return out;
}

/**
 * Real-event entries by `event::match::alliance::team`, earliest wins (the verification page's lookup). T-379: an entry that records no alliance (for one, a
 * match added by hand, which had no schedule to take the alliance from) stands for its robot on either alliance, as on Accuracy Compare, but only where no
 * entry that knows its alliance exists. A robot plays on one alliance per match, so the other alliance's key is never asked for that robot.
 */
export function originalEntriesByKey(entries: readonly ScoutEntry[]): Map<string, ScoutEntry> {
  const known = new Map<string, ScoutEntry>();
  const unknown = new Map<string, ScoutEntry>();
  const keep = (map: Map<string, ScoutEntry>, key: string, entry: ScoutEntry) => {
    const existing = map.get(key);
    if (!existing || submittedMs(entry) < submittedMs(existing)) map.set(key, entry);
  };
  for (const entry of entries) {
    if (isPracticeSession(entry) || entry.teamNumber <= 0) continue;
    const eventKey = eventKeyOf(entry);
    const matchKey = entryMatchId(entry);
    if (!eventKey || !matchKey) continue;
    const alliance = entryAlliance(entry);
    const keyFor = (a: string) => `${eventKey}::${matchKey}::${a}::${entry.teamNumber}`;
    if (alliance) keep(known, keyFor(alliance), entry);
    else for (const a of ["red", "blue"]) keep(unknown, keyFor(a), entry);
  }
  for (const [key, entry] of unknown) if (!known.has(key)) known.set(key, entry);
  return known;
}

/** Practice-session entries by session id. */
export function practiceEntriesBySession(entries: readonly ScoutEntry[]): Map<string, ScoutEntry[]> {
  const out = new Map<string, ScoutEntry[]>();
  for (const entry of entries) {
    if (!isPracticeSession(entry) || !entry.sessionId) continue;
    out.set(entry.sessionId, [...(out.get(entry.sessionId) ?? []), entry]);
  }
  return out;
}

/** The re-scout's exemplar entry: its session's entry for the same robot. */
export function exemplarFor(rescout: Pick<Rescout, "practiceSessionId" | "teamNumber">, sessions: ReadonlyMap<string, ScoutEntry[]>): ScoutEntry | null {
  if (!rescout.practiceSessionId) return null;
  return (sessions.get(rescout.practiceSessionId) ?? []).find((e) => e.teamNumber === rescout.teamNumber) ?? null;
}

/** The plugin's field-by-field diff of two entries; null when their game cannot be compared (no rebuildable document). */
export function compareEntries(original: ScoutEntry, exemplar: ScoutEntry, plugins: ProgramGamePlugins = []): RescoutDiff | null {
  const a = entryGameDoc(original, plugins);
  const b = entryGameDoc(exemplar, plugins);
  if (!a || !b) return null;
  return a.plugin.compareToExemplar(a.doc, b.doc);
}

/** Mean of the robots' weighted differences, one decimal; null when no robot has both entries. */
export function meanDiff(diffs: readonly number[]): number | null {
  if (diffs.length === 0) return null;
  return Math.round((diffs.reduce((s, d) => s + d, 0) / diffs.length) * 10) / 10;
}

export type TeamComparison = {
  teamNumber: number;
  robotLabel: string;
  original: ScoutEntry | null;
  exemplar: ScoutEntry | null;
  diff: RescoutDiff | null;
  originalScore: PhaseScore | null;
  exemplarScore: PhaseScore | null;
};

export type MatchComparison = {
  teams: TeamComparison[];
  /** Mean line-by-line difference over the robots with both entries; null when there is none. */
  summaryPercent: number | null;
};

function scoreOf(entry: ScoutEntry | null, plugins: ProgramGamePlugins): PhaseScore | null {
  const found = entry ? entryGameDoc(entry, plugins) : null;
  return found ? found.plugin.scoreDoc(found.doc) : null;
}

/** T-254: the earliest entry per robot of one practice session (the "original" of a practice session's re-scout). */
export function sessionOriginalEntries(entries: readonly ScoutEntry[], sessionId: string): Map<number, ScoutEntry> {
  const out = new Map<number, ScoutEntry>();
  for (const entry of entries) {
    if (!isPracticeSession(entry) || entry.sessionId !== sessionId || entry.teamNumber <= 0) continue;
    const existing = out.get(entry.teamNumber);
    if (!existing || submittedMs(entry) < submittedMs(existing)) out.set(entry.teamNumber, entry);
  }
  return out;
}

/**
 * Everything the Accuracy Compare page shows for one event, match and alliance. `sessionId` (T-254): the practice session a practice re-scout verifies; its
 * entries are then the originals, and only that session's re-scouts count. Without it, the live scouting and the real-event re-scouts.
 * `plugins`: the program layer's own game plugins (`ProgramData.games.plugins`), for entries of a game the default program's adapter does not know.
 */
export function buildMatchComparison(input: { entries: readonly ScoutEntry[]; rescouts: readonly Rescout[]; eventKey: string; matchKey: string; alliance: RescoutAlliance; sessionId?: string; plugins?: ProgramGamePlugins }): MatchComparison {
  const { entries, rescouts, eventKey, matchKey, alliance } = input;
  const sessionId = input.sessionId ?? "";
  const plugins = input.plugins ?? [];
  const event = normalizeEventKey(eventKey);
  const match = normalizeCsMatchId(matchKey);

  const submitted = rescouts.filter(
    (r) => r.originalSessionId === sessionId && r.matchKey !== "" && r.eventKey !== "" && normalizeEventKey(r.eventKey) === event && normalizeCsMatchId(r.matchKey) === match && (r.alliance ?? "red") === alliance && isSubmittedRescout(r)
  );
  // One re-scout per team (the earliest), as the verification page groups them.
  const group = [...groupRescouts(submitted, 1).values()].find((g) => g.alliance === alliance)?.rescouts ?? [];

  const originals = sessionId ? sessionOriginalEntries(entries, sessionId) : originalEntriesForMatch(entries, eventKey, matchKey, alliance);
  const sessions = practiceEntriesBySession(entries);
  const teamNumbers = group.length > 0 ? group.map((r) => r.teamNumber).sort((a, b) => a - b) : [...originals.keys()].sort((a, b) => a - b);

  const teams = teamNumbers.map((teamNumber, index): TeamComparison => {
    const original = originals.get(teamNumber) ?? null;
    const rescout = group.find((r) => r.teamNumber === teamNumber);
    const exemplar = rescout ? exemplarFor(rescout, sessions) : null;
    return {
      teamNumber,
      robotLabel: `Robot ${index + 1}`,
      original,
      exemplar,
      diff: original && exemplar ? compareEntries(original, exemplar, plugins) : null,
      originalScore: scoreOf(original, plugins),
      exemplarScore: scoreOf(exemplar, plugins),
    };
  });
  return { teams, summaryPercent: meanDiff(teams.flatMap((t) => (t.diff ? [t.diff.diffPercent] : []))) };
}

/** T-254: the alliances whose re-scout is finished (every robot re-scouted), newest first: the list the Accuracy Compare page shows when no match is picked. */
export function finishedRescouts(rescouts: readonly Rescout[], allianceSize?: number): RescoutGroup[] {
  const latest = (g: RescoutGroup): number => Math.max(0, ...g.rescouts.map((r) => r.submittedAt || r.updatedAt));
  return [...groupRescouts(rescouts.filter((r) => !isDeletedRescout(r)), allianceSize).values()].filter((g) => g.complete).sort((a, b) => latest(b) - latest(a));
}

/** Per complete high-accuracy group: its mean difference between each re-scouted robot and the live scouting of the same robot. */
export function groupComparisons(groups: Iterable<RescoutGroup>, originals: ReadonlyMap<string, ScoutEntry>, sessions: ReadonlyMap<string, ScoutEntry[]>, minAccuracy: number, plugins: ProgramGamePlugins = []): Map<string, GroupComparison> {
  const out = new Map<string, GroupComparison>();
  for (const group of groups) {
    // T-198: a practice group has no live scouting to compare with (its verdict is the similarity check).
    if (group.originalSessionId || !group.complete || (group.accuracy ?? 0) < minAccuracy) continue;
    const diffs: number[] = [];
    for (const row of group.rescouts) {
      const exemplar = exemplarFor(row, sessions);
      const original = originals.get(`${group.eventKey}::${group.matchKey}::${group.alliance}::${row.teamNumber}`);
      if (!exemplar || !original) continue;
      const diff = compareEntries(original, exemplar, plugins);
      if (diff) diffs.push(diff.diffPercent);
    }
    const mean = meanDiff(diffs);
    if (mean !== null) out.set(group.key, { diffPercent: mean });
  }
  return out;
}
