"use client";

import { useMemo, useState } from "react";
import { useActiveEvents } from "@/lib/active-event";
import { canonicalEventKey } from "@/lib/events/event-key";
import { eventLabel, withEventYear } from "@/lib/events/names";
import { useEventNames } from "@/lib/events/use-event-names";
import { useFormEntries } from "@/lib/form-entries";
import type { FormEntry } from "@/lib/form-entries-model";
import { useForms } from "@/lib/forms/forms-context";
import { useFormDisplayNames } from "@/lib/forms/use-form-display-name";
import { awardLabel } from "@/lib/judge-book/model";
import { useJudgeBook } from "@/lib/judge-book/store";
import { assignedEventCodes } from "@/lib/profile/assigned-events";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { useRecapConfig } from "@/lib/recap/use-recap-config";
import { planRecaps, type PendingRecap, type RecapGame, type RecapListItem } from "@/lib/recap/plan";
import { upcomingGameId } from "@/lib/analytics/event-defaults";
import { isGuestMember } from "@/lib/scout-stats/guests";
import { useScoutStatsSources } from "@/lib/scout-stats/use-scout-stats";
import { useTeamAssignmentSlots } from "@/lib/scout-status/use-assignments";
import { useTeamAssignmentDocs } from "@/lib/team-assignments/store";

// T-093: the browser side of the Event Recap. Beyond the Judge Book it reads nothing of its own: the same team sources the profile and Achievements pages already load
// (entries, practice sessions, the roster, published assignments) and the event names and dates the app already resolves. The recap is computed, never stored.
// T-112 (read-cost report, owner "go" 2026-12-06): the Judge Book is ONE team-document listener (`useJudgeBook`), mounted on the list and on the story; the team-wide form
// entries (up to nine listeners for the root program) are read ONLY on the story page (`withForms`), through the existing `useFormEntries`, so the list stays free of them.

export type MyRecaps =
  | { status: "loading" }
  | {
      status: "ready";
      /** False for a Guest Scout (the shared guest account has no person to recap) and for an account with no team. */
      eligible: boolean;
      recaps: RecapListItem[];
      pending: PendingRecap[];
      /** What could not be read, in plain words (a read that fails must say so). */
      notes: string[];
      /** The program's games (T-203), so a story route can find its game. */
      games: readonly RecapGame[];
    };

/** T-203: every game of the program: the scouted ones and the config-only ones (an upcoming or unscouted game still has events and recaps). */
export function recapGames(seasons: readonly { id: string; name: string; apiSeason: number }[], otherGames: readonly { apiSeason: number; name: string }[] = []): RecapGame[] {
  const games: RecapGame[] = seasons.map((s) => ({ id: s.id, name: s.name, apiSeason: s.apiSeason }));
  for (const o of otherGames) if (!games.some((g) => g.apiSeason === o.apiSeason)) games.push({ id: upcomingGameId(o.name), name: o.name, apiSeason: o.apiSeason });
  return games;
}

export function useMyRecaps(uid: string | null, teamId: string | null, options: { withForms?: boolean } = {}): MyRecaps {
  const withForms = options.withForms === true;
  const { event: eventRules, judgeBook } = useProgramConfig();
  const program = useProgram();
  const sources = useScoutStatsSources(teamId);
  const { slotsByEvent, loaded: slotsLoaded } = useTeamAssignmentSlots(teamId);
  const { docs: teamDocs, loaded: teamDocsLoaded } = useTeamAssignmentDocs(teamId);
  const { allEvents } = useActiveEvents();
  const personTeam = uid ? teamId : null;
  const book = useJudgeBook(program, personTeam, null);
  // T-113: the team's manual awards and recap dates, one server read (remembered for two minutes), not a listener.
  const recapConfig = useRecapConfig(personTeam);
  const { entries: formEntries, loaded: formsLoaded } = useFormEntries(withForms ? personTeam : null, { game: "all" });
  const forms = useForms();
  const displayNames = useFormDisplayNames();
  const [nowMs] = useState(() => Date.now());
  const keyShape = eventRules.keyShape;
  const games = useMemo(() => recapGames(forms.allSeasons, eventRules.otherGames), [forms.allSeasons, eventRules.otherGames]);
  const championshipEnds = eventRules.championshipEnds;

  const assigned = useMemo(() => (uid ? assignedEventCodes({ uid, slotsByEvent, teamDocs }) : []), [uid, slotsByEvent, teamDocs]);
  const assignedMatchesByKey = useMemo(() => {
    const out = new Map<string, number>();
    if (!uid) return out;
    for (const [code, slots] of slotsByEvent) {
      const matches = new Set(slots.filter((s) => s.scoutUid === uid).map((s) => `${s.matchType}|${s.matchNumber}`));
      if (matches.size > 0) out.set(canonicalEventKey(keyShape, code), matches.size);
    }
    return out;
  }, [uid, slotsByEvent, keyShape]);

  // Every event the person has facts for, named and dated through the shared chain (a bare key is never shown).
  const codes = useMemo(() => {
    const set = new Set<string>();
    for (const e of sources.entries) if (e.uid === uid && e.eventCode) set.add(e.eventCode);
    for (const s of sources.sessions) if (s.uid === uid && s.eventCode) set.add(s.eventCode);
    for (const c of assigned) set.add(c);
    return [...set];
  }, [uid, sources.entries, sources.sessions, assigned]);
  const names = useEventNames(codes);

  const me = sources.members.find((m) => m.uid === uid) ?? null;
  // The Judge Book counts as loaded once it answered (a failed read answers too, and says so in `notes`).
  const ready = !!uid && !!teamId && sources.loaded && slotsLoaded && teamDocsLoaded && book.loaded && recapConfig.status !== "loading" && (!withForms || formsLoaded);
  const judgeBookFailed = book.error !== null;
  const recapConfigFailed = recapConfig.status === "error";
  const teamRecapConfig = recapConfig.config;

  return useMemo<MyRecaps>(() => {
    if (!uid || !teamId) return { status: "ready", eligible: false, recaps: [], pending: [], notes: [], games };
    if (!ready) return { status: "loading" };
    if (me && isGuestMember(me)) return { status: "ready", eligible: false, recaps: [], pending: [], notes: [], games };
    const byKey = new Map<string, { code: string; info: (typeof allEvents)[number] | null }>();
    for (const code of codes) byKey.set(canonicalEventKey(keyShape, code), { code, info: allEvents.find((e) => canonicalEventKey(keyShape, e.code) === canonicalEventKey(keyShape, code)) ?? null });
    for (const e of allEvents) {
      const key = canonicalEventKey(keyShape, e.code);
      if (!byKey.has(key)) byKey.set(key, { code: e.code, info: e });
    }
    const formLabel = (e: FormEntry) => {
      const form = forms.latest(e.formId);
      return form ? displayNames.forForm(form) : displayNames.forType(e.formType, e.formId);
    };
    const { recaps, pending } = planRecaps({
      uid,
      // T-253: events that ended before the person joined (account creation) are left out.
      joinedAtMs: me?.joinedAtMs ?? null,
      keyShape,
      games,
      championshipEnds,
      entries: sources.entries,
      sessions: sources.sessions,
      assignedEventKeys: assigned,
      assignedMatchesByKey,
      eventName: (key) => {
        const row = byKey.get(key);
        const raw = row?.info?.name ?? (row ? names[row.code]?.name : undefined) ?? eventLabel({ key });
        return withEventYear(raw, key);
      },
      now: nowMs,
      formEntries: withForms ? formEntries : undefined,
      formLabel,
      judgeCards: judgeBookFailed ? [] : book.cards,
      recapConfig: teamRecapConfig,
      awardLabel: (id) => awardLabel(judgeBook.groups, id),
      judgingEvents: allEvents.map((e) => ({ key: e.code, dateStart: e.dateStart, dateEnd: e.dateEnd, timezone: e.timezone, country: e.country, stateProv: e.stateProv })),
    });
    const notes: string[] = [];
    if (judgeBookFailed) notes.push("The Judge Book could not be read, so judging screens are missing.");
    if (recapConfigFailed) notes.push("The team's awards and recap dates could not be read, so awards are missing and recaps open when the season's Championship ends.");
    return { status: "ready", eligible: true, recaps, pending, notes, games };
  }, [uid, teamId, ready, me, codes, allEvents, keyShape, games, championshipEnds, sources.entries, sources.sessions, assigned, assignedMatchesByKey, names, nowMs, withForms, formEntries, forms, displayNames, book, judgeBookFailed, judgeBook, recapConfigFailed, teamRecapConfig]);
}
