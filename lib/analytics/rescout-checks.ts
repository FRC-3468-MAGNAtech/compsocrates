import { normalizeEventKey } from "@/config/event";
import { normalizeCsMatchId } from "@/data/cs/match-id";
import { entryMatchId, normalizeAlliance } from "@/lib/analytics/cs-docs";
import { originalEntriesByKey } from "@/lib/analytics/rescout-compare";
import { RESCOUT_FLAG_ID, isRescoutExcluded } from "@/lib/analytics/rescout-flag";
import { allianceAccuracyOf, rescoutVerdict, type OriginalRobot, type RescoutVerdict } from "@/lib/analytics/rescout-verdict";
import { groupRescouts, type Rescout, type RescoutGroup } from "@/lib/analytics/rescouts";
import { isScored, type AutoFlag, type ScoutEntry } from "@/lib/scout-entries";

// T-099: the verdicts of a team's re-scouted alliances against its live entries, and what they do to those entries (a derived auto flag, which leaves the match out
// of stats while it is live) and to its scouts (a verified mark, or a flag with a suspicion share). Pure, so it is unit tested (rescout-checks.test.ts).

export type AllianceCheck = {
  key: string;
  group: RescoutGroup;
  verdict: RescoutVerdict;
  /** Every real-event entry of this alliance's robots in this match (the entries a failed check flags). */
  entryIds: string[];
  /** The people credited or flagged: the robots' live scouts and the request's `originalScoutIds`. */
  scoutIds: string[];
  /** T-198: the practice session the check verifies, or null for a real-event alliance. */
  sessionId: string | null;
  /** T-198: that session's mode ("trial" or "competitive"), from its entries; null for a real-event alliance or when unknown. */
  mode: string | null;
};

const isLive = (e: Pick<ScoutEntry, "source">): boolean => e.source === "event";

/** T-198: the entries of one practice session, the earliest per robot (a robot scouted twice in one session keeps its first entry). */
function sessionEntries(entries: readonly ScoutEntry[], sessionId: string): ScoutEntry[] {
  const out = new Map<number, ScoutEntry>();
  for (const e of entries) {
    if (isLive(e) || e.sessionId !== sessionId || e.teamNumber <= 0) continue;
    const known = out.get(e.teamNumber);
    if (!known || Date.parse(e.submittedAt) < Date.parse(known.submittedAt)) out.set(e.teamNumber, e);
  }
  return [...out.values()];
}

/** Real-event entries of an alliance's robots in one match: on the alliance, or with no alliance recorded (then the robot's membership decides). */
export function allianceMemberEntries<T extends Pick<ScoutEntry, "source" | "eventCode" | "matchType" | "matchNumber" | "legacy" | "teamNumber" | "alliance">>(real: readonly T[], alliance: { eventKey: string; matchKey: string; alliance: "red" | "blue"; teams: readonly number[] }): T[] {
  const event = normalizeEventKey(alliance.eventKey);
  const match = normalizeCsMatchId(alliance.matchKey);
  return real.filter((e) => {
    if (!isLive(e) || normalizeEventKey(e.eventCode) !== event || entryMatchId(e) !== match) return false;
    if (!alliance.teams.includes(e.teamNumber)) return false;
    const a = normalizeAlliance(e.alliance);
    return a === alliance.alliance || a === null;
  });
}

const groupEntries = (real: readonly ScoutEntry[], group: RescoutGroup): ScoutEntry[] => allianceMemberEntries(real, { eventKey: group.eventKey, matchKey: group.matchKey, alliance: group.alliance, teams: group.teamNumbers });

/**
 * The verdict of every alliance with a submitted re-scout, keyed by the group key (`event::match::alliance`, plus the session for a practice one). A real-event
 * alliance is judged against its live entries; a practice one (T-198) against the entries of the session it verifies, by the same rules.
 */
export function rescoutChecks(rescouts: readonly Rescout[], entries: readonly ScoutEntry[], allianceSize?: number): Map<string, AllianceCheck> {
  const out = new Map<string, AllianceCheck>();
  const groups = groupRescouts(rescouts, allianceSize);
  if (groups.size === 0) return out;
  const real = entries.filter(isLive);
  const earliest = originalEntriesByKey(real);

  for (const group of groups.values()) {
    if (group.originalSessionId) {
      const members = sessionEntries(entries, group.originalSessionId);
      const originals = new Map<number, OriginalRobot>();
      for (const team of group.teamNumbers) {
        const entry = members.find((e) => e.teamNumber === team);
        if (entry) originals.set(team, { teamNumber: team, score: isScored(entry) ? entry.score.total : null, scoutId: entry.uid, scoutName: entry.scoutName });
      }
      // The session's accuracy as stored on the request (the entries of a practice session carry no alliance accuracy of their own).
      const originalAccuracy = group.rescouts.map((r) => r.originalAccuracy).find((a): a is number => a !== null) ?? null;
      const verdict = rescoutVerdict(group, originalAccuracy, originals);
      const scoutIds = new Set<string>([...members.map((e) => e.uid), ...group.rescouts.flatMap((r) => r.originalScoutIds)].filter((id) => id !== ""));
      const mode = members.find((e) => e.mode)?.mode ?? null;
      out.set(group.key, { key: group.key, group, verdict, entryIds: members.map((e) => e.id), scoutIds: [...scoutIds], sessionId: group.originalSessionId, mode });
      continue;
    }
    const members = groupEntries(real, group);
    const originals = new Map<number, OriginalRobot>();
    for (const team of group.teamNumbers) {
      const entry = earliest.get(`${group.eventKey}::${group.matchKey}::${group.alliance}::${team}`);
      if (entry) originals.set(team, { teamNumber: team, score: isScored(entry) ? entry.score.total : null, scoutId: entry.uid, scoutName: entry.scoutName });
    }
    const stored = group.rescouts.map((r) => r.originalAccuracy).find((a): a is number => a !== null) ?? null;
    const originalAccuracy = stored ?? allianceAccuracyOf(members);
    const verdict = rescoutVerdict(group, originalAccuracy, originals);
    const scoutIds = new Set<string>([...[...originals.values()].map((o) => o.scoutId), ...group.rescouts.flatMap((r) => r.originalScoutIds)].filter((id) => id !== ""));
    out.set(group.key, { key: group.key, group, verdict, entryIds: members.map((e) => e.id), scoutIds: [...scoutIds], sessionId: null, mode: null });
  }
  return out;
}

/**
 * T-198: the practice sessions whose entries carry a live (un-dismissed) failed re-scout flag are left out, like a session a lead excluded: derived here, never
 * stored. Scout Accuracy, My Scouting and Best Scout read the sessions for practice accuracy, so a failed practice verification leaves that session out of them.
 */
export function withFailedPracticeSessions<S extends { id: string; excluded: boolean }>(sessions: readonly S[], flaggedEntries: readonly Pick<ScoutEntry, "source" | "sessionId" | "autoFlags">[]): S[] {
  const failed = new Set<string>();
  for (const e of flaggedEntries) if (!isLive(e) && e.sessionId && isRescoutExcluded(e)) failed.add(e.sessionId);
  if (failed.size === 0) return sessions as S[];
  return sessions.map((s) => (failed.has(s.id) && !s.excluded ? { ...s, excluded: true } : s));
}

/** The detail line a flagged entry shows: the alliance's result, and (for the robot's own live scout) that scout's share. */
function flagDetail(check: AllianceCheck, entry: ScoutEntry): string {
  const v = check.verdict;
  const own = v.suspects.find((s) => s.teamNumber === entry.teamNumber && s.scoutId === entry.uid);
  const head = `The re-scout matched this alliance's robot scores ${v.similarity}% (it needed ${v.required}%).`;
  return own ? `${head} Robot ${own.teamNumber}, scouted by ${own.scoutName || "Unknown"}: ${own.similarity}% similar, ${own.suspicion}% of the difference between the two scouts.` : head;
}

/**
 * The entries with the re-scout flag added to every real-event entry of an alliance whose check FAILED. `dismissedIds` are the entries whose flags an admin has
 * dismissed (the existing per-entry dismissal). Nothing is stored; `excluded` is never changed (the selection reads `isRescoutExcluded`).
 */
export function withRescoutFlags(entries: readonly ScoutEntry[], checks: ReadonlyMap<string, AllianceCheck>, dismissedIds: ReadonlySet<string>): ScoutEntry[] {
  const failed = new Map<string, AllianceCheck>();
  for (const check of checks.values()) {
    if (check.verdict.status !== "failed") continue;
    for (const id of check.entryIds) failed.set(id, check);
  }
  if (failed.size === 0) return entries as ScoutEntry[];
  return entries.map((entry) => {
    const check = failed.get(entry.id);
    if (!check || entry.autoFlags.some((f) => f.ruleId === RESCOUT_FLAG_ID)) return entry;
    const flag: AutoFlag = { ruleId: RESCOUT_FLAG_ID, dismissed: dismissedIds.has(entry.id), detail: flagDetail(check, entry) };
    return { ...entry, autoFlags: [...entry.autoFlags, flag] };
  });
}

/**
 * T-201: the entries with the re-scout flag added for every failed check, the dismissals read from the team's flag states (`isDismissed`). The same derivation the
 * Analytics data uses, for Scout Accuracy and My Scouting, so a failed alliance also leaves its scouts' real-event accuracy. No re-scouts: the entries unchanged.
 */
export function flagFailedRescouts(entries: readonly ScoutEntry[], rescouts: readonly Rescout[], allianceSize: number | undefined, isDismissed: (entryId: string) => boolean): ScoutEntry[] {
  if (rescouts.length === 0) return entries as ScoutEntry[];
  const checks = rescoutChecks(rescouts, entries, allianceSize);
  const dismissed = new Set(entries.filter((e) => isDismissed(e.id)).map((e) => e.id));
  return withRescoutFlags(entries, checks, dismissed);
}

/**
 * T-321: a PASSED re-scout check counts as verified: each real-event entry of that alliance takes the higher of its own accuracy and the re-scout's (owner decision
 * 2026-12-13). Derived on read, nothing stored. Every entry of one alliance carries the same accuracy, so the alliance's partners still match after the lift.
 */
export function liftVerifiedRescouts(entries: readonly ScoutEntry[], checks: ReadonlyMap<string, AllianceCheck>): ScoutEntry[] {
  const lift = new Map<string, number>();
  for (const check of checks.values()) {
    const rescout = check.group.accuracy;
    if (check.verdict.status !== "passed" || check.sessionId !== null || typeof rescout !== "number" || !Number.isFinite(rescout)) continue;
    // The re-scout accuracy is a whole percent (calculateRescoutAccuracy); an entry stores a fraction (0-1).
    for (const id of check.entryIds) lift.set(id, Math.max(lift.get(id) ?? -Infinity, rescout / 100));
  }
  if (lift.size === 0) return entries as ScoutEntry[];
  return entries.map((entry) => {
    const to = lift.get(entry.id);
    const value = entry.accuracy?.value;
    if (to === undefined || !entry.accuracy || entry.accuracy.status !== "complete" || typeof value !== "number" || value >= to) return entry;
    return { ...entry, accuracy: { ...entry.accuracy, value: to } };
  });
}

/** T-201 + T-321: the failed checks flag their alliances (which then leave scouts' accuracy) and the passed ones lift theirs; one derivation of the checks. */
export function applyRescoutChecks(entries: readonly ScoutEntry[], rescouts: readonly Rescout[], allianceSize: number | undefined, isDismissed: (entryId: string) => boolean): ScoutEntry[] {
  if (rescouts.length === 0) return entries as ScoutEntry[];
  const checks = rescoutChecks(rescouts, entries, allianceSize);
  const dismissed = new Set(entries.filter((e) => isDismissed(e.id)).map((e) => e.id));
  return liftVerifiedRescouts(withRescoutFlags(entries, checks, dismissed), checks);
}

/** T-368: the real-event entries of every alliance whose re-scout check PASSED (verified): derived, nothing stored. */
export function verifiedEntryIds(checks: ReadonlyMap<string, AllianceCheck> | undefined): Set<string> {
  const out = new Set<string>();
  for (const check of checks?.values() ?? []) if (check.verdict.status === "passed" && check.sessionId === null) for (const id of check.entryIds) out.add(id);
  return out;
}

/** What the checks say about one scout. */
export type ScoutRescoutMarks = {
  /** Alliances whose re-scout passed the check with this scout among its live scouts. */
  verified: number;
  /** Alliances whose re-scout failed the check with this scout among its live scouts, with the scout's suspicion share when the scout scouted a compared robot. */
  flagged: { matchKey: string; eventKey: string; alliance: string; suspicion: number | null; similarity: number | null; required: number | null }[];
};

/**
 * Per scout uid: verified count and failed-check flags for one Scout Accuracy tab: Real Event counts the live alliances, Trial and Competitive (T-198) the practice
 * sessions of that mode.
 */
export function scoutRescoutMarks(checks: ReadonlyMap<string, AllianceCheck>, category: "real-event" | "trial" | "competitive" = "real-event"): Map<string, ScoutRescoutMarks> {
  const out = new Map<string, ScoutRescoutMarks>();
  const marks = (id: string): ScoutRescoutMarks => {
    let m = out.get(id);
    if (!m) {
      m = { verified: 0, flagged: [] };
      out.set(id, m);
    }
    return m;
  };
  for (const check of checks.values()) {
    const { verdict, group } = check;
    if (category === "real-event" ? check.sessionId !== null : check.sessionId === null || check.mode !== category) continue;
    if (verdict.status === "passed") for (const id of check.scoutIds) marks(id).verified += 1;
    else if (verdict.status === "failed") {
      for (const id of check.scoutIds) {
        const suspect = verdict.suspects.find((s) => s.scoutId === id);
        marks(id).flagged.push({ matchKey: normalizeCsMatchId(group.matchKey), eventKey: group.eventKey, alliance: group.alliance, suspicion: suspect?.suspicion ?? null, similarity: verdict.similarity, required: verdict.required });
      }
    }
  }
  return out;
}
