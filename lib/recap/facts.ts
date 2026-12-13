import { canonicalEventKey, type EventKeyShape } from "@/lib/events/event-key";
import { playoffLabel } from "@/lib/events/finals-registry";
import type { MatchType } from "@/lib/events/types";
import type { FormEntry } from "@/lib/form-entries-model";
import type { JudgeBookCard } from "@/lib/judge-book/model";
import type { PracticeSession } from "@/lib/practice-sessions";
import { longestStreak, uniqueDays } from "@/lib/profile/streak";
import type { ScoutEntry } from "@/lib/scout-entries";
import { emptyRecapFacts, type RecapFacts } from "@/lib/recap/model";

// T-093 / T-094: what one person DID at one event, from data the app already reads (no new reads). Pure. The caller passes the program's key shape
// and its labels, so nothing here names a program.

const MATCH_PREFIX: Record<MatchType, string> = { Practice: "P", Qualification: "Q", Playoff: "F" };

export type RecapFactsInput = {
  uid: string;
  /** The event, in the program's canonical key form. */
  eventKey: string;
  /** T-203: a game recap covers every event of the game: these keys replace `eventKey` when given. */
  eventKeys?: readonly string[];
  /** T-203: a game recap counts EVERY practice session of the game (`seasonId`), not only sessions against its events. */
  seasonId?: string;
  /** Owner follow-up to T-203: decides which sessions belong to the game recap (prescouting games move sessions between games); absent: `seasonId` matches. */
  sessionInGame?: (session: PracticeSession) => boolean;
  /** T-203: the names of the season's events the person was assigned to, listed on the first screen. */
  eventNames?: readonly string[];
  keyShape: EventKeyShape;
  entries: readonly ScoutEntry[];
  formEntries: readonly FormEntry[];
  sessions: readonly PracticeSession[];
  /** The team's Judge Book cards. Cards are not tied to an event, so `judgingWindow` bounds them (see below). */
  judgeCards: readonly JudgeBookCard[];
  /** Epoch ms. A card counts when it was written (or edited) inside the window; either end may be left open. **Unverified as a choice:** the owner has not said what window a judge's recap covers. */
  judgingWindow?: { fromMs?: number; toMs?: number };
  /** T-112: replaces `judgingWindow` when given: whether a card time belongs to THIS event (`inJudgingWindow` of `lib/recap/judging.ts`). An event with no judging window passes `() => false`. */
  inJudgingWindow?: (ms: number) => boolean;
  /** Match slots the person was given at this event (published assignments), and whether any assignment (slot, pit, team strategy) puts them here. */
  assignedMatches: number;
  assigned: boolean;
  /** The events of the season with a published assignment for the person (`assignedEventCodes`, same source as the profile). */
  assignedEventKeysInSeason: readonly string[];
  /** The form's display name for a form entry (the program and the form's own name decide it). */
  formLabel: (entry: FormEntry) => string;
  /** The award's display name from its id (`awardLabel` of the program's Judge Book config). */
  awardLabel: (id: string) => string;
  /** Awards won, entered by hand (a later build). */
  awards?: readonly { title: string }[];
};

const pct = (value: number) => Math.round(value * 100);
const mean = (values: number[]) => (values.length > 0 ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null);
const best = (values: number[]) => (values.length > 0 ? Math.round(Math.max(...values)) : null);

export function buildRecapFacts(input: RecapFactsInput): RecapFacts {
  const { uid, keyShape } = input;
  const canon = (key: string | null | undefined) => canonicalEventKey(keyShape, key ?? "");
  const scope = new Set((input.eventKeys ?? [input.eventKey]).map(canon));
  const inScope = (key: string | null | undefined) => scope.has(canon(key));
  const facts = emptyRecapFacts();

  facts.event = {
    assigned: input.assigned,
    assignedMatches: input.assignedMatches,
    eventsAttendedInSeason: new Set(input.assignedEventKeysInSeason.map(canon)).size,
    ...(input.eventNames && input.eventNames.length > 0 ? { eventNames: [...new Set(input.eventNames)] } : {}),
  };

  // Match scouting: the person's real (event or live) entries at this event (or the game's events); practice and excluded entries are out, as on the profile.
  const own = input.entries.filter((e) => e.uid === uid && (e.source === "event" || e.source === "live") && !e.excluded && inScope(e.eventCode));
  if (own.length > 0) {
    const scored = own.filter((e) => e.accuracy?.status === "complete" && e.accuracy.value !== null);
    const accuracies = scored.map((e) => pct(e.accuracy?.value ?? 0));
    let bestEntry: ScoutEntry | null = null;
    for (const e of scored) if (bestEntry === null || (e.accuracy?.value ?? 0) > (bestEntry.accuracy?.value ?? 0)) bestEntry = e;
    facts.scouting = {
      entries: own.length,
      teams: new Set(own.map((e) => e.teamNumber)).size,
      matches: new Set(own.map((e) => `${e.matchType}|${e.matchNumber}`)).size,
      perfectEntries: accuracies.filter((a) => a >= 100).length,
      meanAccuracy: mean(accuracies),
      bestAccuracy: best(accuracies),
      bestMatch: bestEntry ? (playoffLabel(bestEntry) ?? `${MATCH_PREFIX[bestEntry.matchType]}${bestEntry.matchNumber}`) : null,
    };
  }

  // Practice scouting: completed solo Trial and Competitive sessions against a match of this event, or (a game recap, T-203) every such session of the game.
  const sessionInScope = (s: PracticeSession) =>
    input.sessionInGame ? input.sessionInGame(s) : input.seasonId !== undefined ? s.seasonId === input.seasonId : s.eventCode !== null && inScope(s.eventCode);
  const sessions = input.sessions.filter(
    (s) => s.uid === uid && s.kind === "solo" && s.status === "completed" && (s.mode === "trial" || s.mode === "competitive") && !s.excluded && sessionInScope(s),
  );
  if (sessions.length > 0) {
    const accuracies = sessions.map((s) => s.accuracy).filter((a): a is number => a !== null);
    const dates = sessions.map((s) => s.finishedAt ?? s.startedAt);
    facts.practice = {
      sessions: sessions.length,
      meanAccuracy: mean(accuracies),
      bestAccuracy: best(accuracies),
      perfectSessions: accuracies.filter((a) => Math.round(a) >= 100).length,
      activeDays: uniqueDays(dates).length,
      longestStreakDays: longestStreak(dates),
    };
  }

  // Forms (every non-match-scout form): one row per form, so a person who filled Pit Scout and Drive Reflection gets both screens.
  const byForm = new Map<string, { label: string; entries: number; teams: Set<number>; matches: Set<string> }>();
  for (const e of input.formEntries) {
    if (e.uid !== uid || e.excluded || !inScope(e.eventCode)) continue;
    const row = byForm.get(e.formId) ?? { label: input.formLabel(e), entries: 0, teams: new Set<number>(), matches: new Set<string>() };
    row.entries += 1;
    if (typeof e.teamNumber === "number") row.teams.add(e.teamNumber);
    if (e.matchKey) row.matches.add(e.matchKey);
    byForm.set(e.formId, row);
  }
  facts.forms = [...byForm.entries()]
    .map(([formId, r]) => ({ formId, label: r.label, entries: r.entries, teams: r.teams.size, matches: r.matches.size }))
    .sort((a, b) => b.entries - a.entries || a.label.localeCompare(b.label));

  // Judging: Judge Book cards the person wrote, or edited (an edit that is not the card's creation), inside the window.
  const { fromMs = -Infinity, toMs = Infinity } = input.judgingWindow ?? {};
  const inWindow = input.inJudgingWindow ?? ((ms: number) => ms >= fromMs && ms <= toMs);
  const written = input.judgeCards.filter((c) => c.createdByUid === uid && inWindow(c.createdAt));
  const edited = input.judgeCards.filter((c) => c.updatedByUid === uid && c.updatedAt !== c.createdAt && inWindow(c.updatedAt) && !written.includes(c));
  const touched = [...written, ...edited];
  facts.judging = {
    cardsWritten: written.length,
    cardsEdited: edited.length,
    awards: [...new Set(touched.flatMap((c) => c.awards))].map(input.awardLabel),
  };

  facts.awards = (input.awards ?? []).map((a) => ({ title: a.title }));
  return facts;
}
