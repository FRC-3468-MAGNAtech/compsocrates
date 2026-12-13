import { getMatchesForEvent } from "@/lib/events/matches-client";
import type { EventMatch, MatchType } from "@/lib/events/types";
import { formatMatch } from "@/lib/analytics/game-schema";
import { getEventEntries, notApplicableAccuracy, updateEntry, type AccuracyResult, type AutoFlag } from "@/lib/scout-entries";
import { allianceForTeam, computeAllianceAccuracy } from "@/lib/analytics/accuracy";
import { evaluateAutoFlagRuleIds, type FlagContext } from "@/lib/analytics/flags";
import { builtinFormResolver, type FormResolver } from "@/lib/forms/resolver";
import { DEFAULT_PROGRAM, type ProgramId } from "@/config/programs/types";
import { recomputeQuietly, shouldRecomputeAfterSave } from "@/lib/analytics/recompute-policy";
import { runRescoreWrites } from "@/lib/admin/rescore-apply";
import { withHandScores, type HandScore } from "@/lib/analytics/official-scores";
import { getHandScores } from "@/lib/official-scores";

function matchKey(type: MatchType, number: number) {
  return `${type}-${number}`;
}

/** The API's matches of the event (qualification and playoff), by `matchKey`, and the levels whose read failed (T-356). */
async function readApiMatches(eventCode: string, season: number, program: ProgramId): Promise<{ lookup: Map<string, EventMatch>; failed: Set<MatchType> }> {
  const lookup = new Map<string, EventMatch>();
  const failed = new Set<MatchType>();
  const levels: MatchType[] = ["Qualification", "Playoff"];
  const results = await Promise.all(levels.map((level) => getMatchesForEvent(eventCode, level, season, program)));
  results.forEach((res, i) => {
    if (!res.ok) failed.add(levels[i]);
    else for (const m of res.data) lookup.set(matchKey(m.type, m.matchNumber), m);
  });
  return { lookup, failed };
}

/** The API's matches of the event (qualification and playoff), by `matchKey`. */
export async function buildApiMatchLookup(eventCode: string, season: number, program: ProgramId): Promise<Map<string, EventMatch>> {
  return (await readApiMatches(eventCode, season, program)).lookup;
}

/**
 * T-341: the team's hand-entered official scores for the event (1 document). A read that fails (for one, before the owner deploys the rule) leaves accuracy
 * exactly as it was without them: it never stops a recompute. Admin Panel > Rescore reads them itself and reports a failure there.
 */
async function handScoresOrNone(teamId: string, eventCode: string, program: ProgramId): Promise<HandScore[] | null> {
  try {
    return await getHandScores(teamId, eventCode, program);
  } catch {
    return null;
  }
}

export type EventRescorePatch = {
  entryId: string;
  matchLabel: string;
  /** The entry's match (T-344: a one-match recalculation picks its patches by these). */
  matchType: MatchType;
  matchNumber: number;
  teamNumber: number;
  before: AccuracyResult;
  after: AccuracyResult;
  autoFlags: AutoFlag[];
  /** The entry's stored automatic flags before (so a recompute writes only what changed). */
  beforeAutoFlags: AutoFlag[];
  /**
   * T-356: the entry's alliance has no official score here AND a read that could have given one failed (the API's level, or the hand-entered
   * scores), so `after` says only that the data was not reachable. The automatic recompute after a save does not write these.
   */
  scoreUnavailable?: boolean;
};

/** True when applying a patch would actually change anything a reader would notice. */
export function eventRescorePatchChanges(patch: EventRescorePatch): boolean {
  return patch.before.value !== patch.after.value || patch.before.status !== patch.after.status;
}

/**
 * Computes (without writing) what `recomputeForEvent` would write for every
 * entry in an event — the shared core behind both the real recompute and
 * the Admin Panel's Rescore tab dry-run preview (P9), so the two can never
 * drift apart. Pure aside from the one FIRST API fetch.
 */
/**
 * P21: `resolveForm` says which form each entry was scouted with (default: the built-in with its `formId`), because accuracy needs scoring: an
 * entry whose form has `scoringEnabled: false` is simply "n/a" (never an error), and its automatic flags are evaluated against its own form.
 */
export async function computeEventRescorePlan(
  teamId: string,
  eventCode: string,
  season: number,
  resolveForm: FormResolver = builtinFormResolver,
  program: ProgramId = DEFAULT_PROGRAM,
  /** T-339: the event's hand-entered scores when the caller has them already (Admin Panel > Rescore); read here otherwise. */
  handScores?: readonly HandScore[]
): Promise<EventRescorePatch[]> {
  // T-341: a match the API has no score for takes its hand-entered score; an API score wins
  const [api, hand] = await Promise.all([readApiMatches(eventCode, season, program), handScores ?? handScoresOrNone(teamId, eventCode, program)]);
  const matchLookup = withHandScores(api.lookup, hand ?? []);
  const entries = await getEventEntries(teamId, eventCode, program);

  const patches: EventRescorePatch[] = [];
  for (const entry of entries) {
    const match = matchLookup.get(matchKey(entry.matchType, entry.matchNumber)) ?? null;
    const allianceColor = match ? allianceForTeam(match, entry.teamNumber) : null;
    const allianceTeams = match && allianceColor ? (allianceColor === "red" ? match.redTeams : match.blueTeams) : [];
    const officialAllianceScore = match && allianceColor ? (allianceColor === "red" ? match.redScore : match.blueScore) : null;
    const penaltyPoints =
      match && allianceColor ? (allianceColor === "red" ? match.redPenaltyPoints : match.bluePenaltyPoints) : null;

    const sameMatchEntries = entries.filter(
      (o) => o.id !== entry.id && !o.excluded && o.matchType === entry.matchType && o.matchNumber === entry.matchNumber
    );
    const sameTeamEntries = entries.filter((o) => o.id !== entry.id && !o.excluded && o.teamNumber === entry.teamNumber);

    const form = resolveForm(entry);
    const accuracy = match && form?.scoringEnabled !== false && entry.scored !== false
      ? computeAllianceAccuracy(allianceTeams, officialAllianceScore, penaltyPoints, [
          entry,
          ...sameMatchEntries.filter((o) => !o.excluded),
        ], form)
      : notApplicableAccuracy;

    const ctx: FlagContext = {
      match,
      allianceTeams,
      officialAllianceScore,
      allianceAccuracy: accuracy,
      sameMatchEntries,
      sameTeamEntries,
      form,
    };
    const triggeredIds = evaluateAutoFlagRuleIds(entry, ctx);
    const previouslyDismissed = new Set(entry.autoFlags.filter((f) => f.dismissed).map((f) => f.ruleId));
    const autoFlags = triggeredIds.map((ruleId) => ({ ruleId, dismissed: previouslyDismissed.has(ruleId) }));

    const scoreUnavailable = officialAllianceScore === null && (api.failed.has(entry.matchType) || hand === null);
    patches.push({
      ...(scoreUnavailable ? { scoreUnavailable: true } : {}),
      entryId: entry.id,
      matchLabel: formatMatch(entry),
      matchType: entry.matchType,
      matchNumber: entry.matchNumber,
      teamNumber: entry.teamNumber,
      before: entry.accuracy ?? notApplicableAccuracy,
      after: accuracy,
      autoFlags,
      beforeAutoFlags: entry.autoFlags,
    });
  }
  return patches;
}

const sameNumber = (a: number | null | undefined, b: number | null | undefined) => (a ?? null) === (b ?? null);
/** Same as stored, at the precision a program keeps (the default program stores a whole percent). */
function sameAccuracy(a: AccuracyResult, b: AccuracyResult): boolean {
  const pct = (r: AccuracyResult) => (r.value === null ? null : Math.round(r.value * 100));
  return a.status === b.status && pct(a) === pct(b) && sameNumber(a.officialScore, b.officialScore) && sameNumber(a.scoutedTotal, b.scoutedTotal) && sameNumber(a.penaltyPoints, b.penaltyPoints);
}
const flagKey = (flags: readonly AutoFlag[]) => flags.map((f) => `${f.ruleId}:${f.dismissed ? 1 : 0}`).sort().join("|");

/** T-356: would writing this patch change what is stored (accuracy or automatic flags)? */
export function patchWritesSomething(patch: EventRescorePatch): boolean {
  return !sameAccuracy(patch.before, patch.after) || flagKey(patch.beforeAutoFlags) !== flagKey(patch.autoFlags);
}

/** At most this many read-and-write passes per recompute (see `recomputeForEvent`). */
export const RECOMPUTE_MAX_PASSES = 3;

/**
 * What an event rescore will write. With `skipNoOfficialScore` (a program whose entries have no official score until FIRST posts one) an entry whose new accuracy
 * has no value is left exactly as it is and counted: a missing official score never replaces a recorded accuracy. Without it (the default program) every entry
 * is written, as it always was.
 */
export function selectEventRescoreWrites(patches: readonly EventRescorePatch[], skipNoOfficialScore: boolean): { apply: EventRescorePatch[]; skippedNoOfficialScore: number } {
  if (!skipNoOfficialScore) return { apply: [...patches], skippedNoOfficialScore: 0 };
  const apply = patches.filter((p) => p.after.value !== null);
  return { apply, skippedNoOfficialScore: patches.length - apply.length };
}

/** The fields an event rescore writes on a scout entry: its derived accuracy and automatic flags. Nothing the scout recorded is touched. */
export const EVENT_RESCORE_FIELDS = ["accuracy", "autoFlags"] as const;

/** Writes in chunks of 400; a failure stops the run with a `RescoreApplyError` saying how many went through (re-running is safe). */
export async function applyEventRescorePlan(patches: EventRescorePatch[], program: ProgramId = DEFAULT_PROGRAM, onProgress?: (done: number, total: number) => void): Promise<{ written: number }> {
  return runRescoreWrites(
    patches.map((p) => () => updateEntry(p.entryId, { accuracy: p.after, autoFlags: p.autoFlags }, {}, program)),
    onProgress
  );
}

/**
 * T-344: recalculates one match's entries now: after its hand-entered score is saved, excluded or removed, and from the score's Recalculate button.
 * Unlike an event rescore every changed entry is written, also on a program that otherwise never replaces a recorded accuracy with a missing one:
 * removing or excluding a score has to take back the accuracy it gave (T-343).
 */
export async function recalculateMatch(args: {
  teamId: string;
  eventCode: string;
  season: number;
  matchType: MatchType;
  matchNumber: number;
  resolveForm: FormResolver;
  program: ProgramId;
  handScores: readonly HandScore[];
}): Promise<{ written: number; entries: number }> {
  const { teamId, eventCode, season, matchType, matchNumber, resolveForm, program, handScores } = args;
  const plan = await computeEventRescorePlan(teamId, eventCode, season, resolveForm, program, handScores);
  const mine = plan.filter((p) => p.matchType === matchType && p.matchNumber === matchNumber);
  const { written } = await applyEventRescorePlan(mine.filter(eventRescorePatchChanges), program);
  return { written, entries: mine.length };
}

/**
 * Recomputes accuracy + automatic flags for every entry in an event, against
 * live official match data. Run after every Scout Form submission and from
 * the Recalculate Accuracy button — recomputing the whole event (rather than
 * just the new entry) is what lets a *different* robot's entry flip from
 * "Needs Robots" to "Complete" once its alliance partner gets scouted too.
 */
export async function recomputeForEvent(teamId: string, eventCode: string, season: number, resolveForm: FormResolver = builtinFormResolver, program: ProgramId = DEFAULT_PROGRAM): Promise<void> {
  // T-356: several browsers recompute after their saves at once; one that read the entries earlier (before a partner's entry) could finish last and write
  // its older numbers over newer ones, so a match's accuracy flipped between saves. Each pass writes only what changed, then the entries are read again; the
  // run ends when a pass finds nothing to change, so the last run to finish leaves accuracy matching every entry it saw.
  for (let pass = 0; pass < RECOMPUTE_MAX_PASSES; pass++) {
    const patches = await computeEventRescorePlan(teamId, eventCode, season, resolveForm, program);
    // a failed read (the API or the hand-entered scores) never turns recorded accuracy into "n/a" until the next save: those entries are left as they are
    const writes = patches.filter((p) => !p.scoreUnavailable && patchWritesSomething(p));
    if (writes.length === 0) return;
    await applyEventRescorePlan(writes, program);
  }
}

/**
 * The recompute that follows a save, import or exclusion on a scout page. Fire-and-forget: it returns at once and never throws.
 * - The default program: exactly as before (`recomputeForEvent`, not awaited).
 * - A program with its own entry store: only an admin writes the derived fields (the rules allow no one else to update an entry), so everyone else skips it
 *   and the next admin recompute covers it. A failure is reported quietly and retried; it never reaches the scout.
 */
export function recomputeAfterSave(args: { teamId: string; eventCode: string; season: number; resolveForm: FormResolver; program: ProgramId; ownEntryStore: boolean; isAdmin: boolean }): void {
  const { teamId, eventCode, season, resolveForm, program, ownEntryStore, isAdmin } = args;
  if (!shouldRecomputeAfterSave({ ownEntryStore, isAdmin })) return;
  if (!ownEntryStore) {
    void recomputeForEvent(teamId, eventCode, season, resolveForm, program);
    return;
  }
  void recomputeQuietly(() => recomputeForEvent(teamId, eventCode, season, resolveForm, program));
}
