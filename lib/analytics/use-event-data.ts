"use client";

import { useEffect, useMemo, useState } from "react";
import { getRankingsForEvent, getTeamsForEvent } from "@/lib/events/actions";
import { getMatchesForEvent } from "@/lib/events/matches-client";
import type { ProgramId } from "@/config/programs/types";
import { useProgram } from "@/lib/program/context";
import { scopedKey } from "@/lib/program/paths";
import { useManualEventTeams } from "@/lib/use-manual-event-teams";
import { withManualTeams } from "@/lib/manual-event-teams";
import { matchToOfficial, type OfficialMatch } from "@/lib/analytics/match-breakdown";
import type { EventRanking, EventTeam, MatchType } from "@/lib/events/types";

// FIRST API data Analytics pages join onto scouted teams (P10): team names
// and official qualification rankings. Both go through the existing server
// actions (which are auth-gated and cache server-side); these hooks add a
// tab-level cache so moving between Analytics subpages doesn't refetch, and
// they treat any failure as "no data" — scouting stats are the product, the
// names/ranks are decoration that must never block a page.

export type EventRequest = { code: string; season: number };

const plainKey = (r: EventRequest) => `${r.code}:${r.season}`;
/** The cache key of a request, scoped by program so two programs never share cached results (the default program's keys are unchanged). */
const requestKey = (r: EventRequest, program: ProgramId) => scopedKey(program, plainKey(r));

const RANKING_TTL_MS = 3 * 60 * 1000;
const MATCHES_TTL_MS = 3 * 60 * 1000;

const teamsCache = new Map<string, EventTeam[]>();
const rankingsCache = new Map<string, { data: EventRanking[]; expires: number; failed: boolean }>();
const matchesCache = new Map<string, { data: OfficialMatch[]; expires: number; failed: boolean; fetchedAt: number }>();
/** Event keys whose team-list fetch failed — kept beside the cache because a failure is stored as an empty list. */
const failedTeams = new Set<string>();
const inflight = new Set<string>();

/** A stable string for a request list so hooks re-run only when the *set* of events changes. */
function keyOf(requests: EventRequest[]): string {
  return [...new Set(requests.map(plainKey))].sort().join("|");
}

function parseKey(key: string): EventRequest[] {
  return key === "" ? [] : key.split("|").map((k) => {
    const [code, season] = k.split(":");
    return { code, season: Number(season) };
  });
}

/** Loads (once, cached) each requested event's team list; `loading` until every event has answered. Shared by useTeamNames and useEventTeams. */
function useTeamLists(requests: EventRequest[]): { byEvent: Map<string, EventTeam[]>; loading: boolean; error: boolean } {
  const key = keyOf(requests);
  const program = useProgram();
  const [version, setVersion] = useState(0);

  useEffect(() => {
    for (const r of parseKey(key)) {
      const k = requestKey(r, program);
      if (teamsCache.has(k) || inflight.has(k)) continue;
      inflight.add(k);
      getTeamsForEvent(r.code, r.season, program)
        .then((res) => {
          if (!res.ok) failedTeams.add(k);
          teamsCache.set(k, res.ok ? res.data : []);
        })
        .catch(() => {
          failedTeams.add(k);
          teamsCache.set(k, []);
        })
        .finally(() => {
          inflight.delete(k);
          setVersion((v) => v + 1);
        });
    }
  }, [key, program]);

  return useMemo(() => {
    const byEvent = new Map<string, EventTeam[]>();
    let loading = false;
    let error = false;
    for (const r of parseKey(key)) {
      const cached = teamsCache.get(requestKey(r, program));
      if (cached) byEvent.set(r.code, cached);
      else loading = true;
      if (failedTeams.has(requestKey(r, program))) error = true;
    }
    return { byEvent, loading, error };
    // `version` is the cache's change signal — the cache itself isn't React state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version, program]);
}

/** Team number → short name, merged across the requested events. Fills in as each event's team list arrives. */
export function useTeamNames(requests: EventRequest[]): ReadonlyMap<number, string> {
  const { byEvent } = useTeamLists(requests);
  return useMemo(() => {
    const merged = new Map<number, string>();
    for (const teams of byEvent.values()) for (const t of teams) merged.set(t.teamNumber, t.nameShort);
    return merged;
  }, [byEvent]);
}

/** Every team registered at the requested events (P12: the Pick List's field). `loading` until each event has answered; a failure reads as an empty list. */
export function useEventTeams(requests: EventRequest[]): { teams: EventTeam[]; loading: boolean; error: boolean } {
  const { byEvent, loading, error } = useTeamLists(requests);
  // T-041: numbers an admin typed in for an event the events API has not published (or has not finished publishing) fill in beside the official teams.
  const { forEvent } = useManualEventTeams();
  return useMemo(() => {
    const byNumber = new Map<number, EventTeam>();
    for (const [code, teams] of byEvent) for (const t of withManualTeams(teams, forEvent(code))) if (!byNumber.has(t.teamNumber) || !t.manual) byNumber.set(t.teamNumber, t);
    return { teams: [...byNumber.values()].sort((a, b) => a.teamNumber - b.teamNumber), loading, error };
  }, [byEvent, forEvent, loading, error]);
}

const MATCH_TYPES: MatchType[] = ["Practice", "Qualification", "Playoff"];

/**
 * Every official match (Practice, Qualification, Playoff) of the requested
 * events from the FIRST API, as `OfficialMatch`es. `loading` is true until
 * each requested event has answered at least once. A failed or empty fetch is
 * cached as "no matches" so it isn't retried in a loop (the cache expires, so a
 * live event picks up new results on the next visit).
 */
export function useEventMatches(requests: EventRequest[]): { matches: OfficialMatch[]; loading: boolean; error: boolean; updatedAt: number | null; refreshing: boolean; refresh: () => void } {
  const key = keyOf(requests);
  const program = useProgram();
  const [version, setVersion] = useState(0);
  // FIX4: a manual refresh. It marks the cached entries stale (the old data stays on screen meanwhile) and re-runs the fetch effect.
  const [refreshTick, setRefreshTick] = useState(0);
  const [refreshPending, setRefreshPending] = useState(false);

  useEffect(() => {
    for (const r of parseKey(key)) {
      const k = requestKey(r, program);
      const cached = matchesCache.get(k);
      if ((cached && cached.expires > Date.now()) || inflight.has(`matches:${k}`)) continue;
      inflight.add(`matches:${k}`);
      Promise.all(MATCH_TYPES.map((type) => getMatchesForEvent(r.code, type, r.season, program)))
        .then((results) => {
          const data = results.flatMap((res) => (res.ok ? res.data.map((m) => matchToOfficial(r.code, m)) : []));
          const failed = results.some((res) => !res.ok);
          // A failed refresh keeps the last good list (marked failed) instead of replacing it with nothing.
          const previous = matchesCache.get(k);
          matchesCache.set(k, failed && previous && previous.data.length > 0 && data.length === 0 ? { ...previous, expires: Date.now() + MATCHES_TTL_MS, failed: true } : { data, expires: Date.now() + MATCHES_TTL_MS, failed, fetchedAt: Date.now() });
        })
        .catch(() => {
          const previous = matchesCache.get(k);
          matchesCache.set(k, previous && previous.data.length > 0 ? { ...previous, expires: Date.now() + MATCHES_TTL_MS, failed: true } : { data: [], expires: Date.now() + MATCHES_TTL_MS, failed: true, fetchedAt: Date.now() });
        })
        .finally(() => {
          inflight.delete(`matches:${k}`);
          setVersion((v) => v + 1);
          setRefreshPending(false);
        });
    }
  }, [key, refreshTick, program]);

  const refresh = () => {
    if (key === "") return; // nothing requested, nothing to wait for
    for (const r of parseKey(key)) {
      const cached = matchesCache.get(requestKey(r, program));
      if (cached) cached.expires = 0;
    }
    setRefreshPending(true);
    setRefreshTick((t) => t + 1);
  };

  const state = useMemo(() => {
    const parsed = parseKey(key);
    const matches: OfficialMatch[] = [];
    let loading = false;
    let error = false;
    let updatedAt: number | null = null;
    let refreshing = false;
    for (const r of parsed) {
      const cached = matchesCache.get(requestKey(r, program));
      if (cached) {
        matches.push(...cached.data);
        if (cached.failed) error = true;
        // The oldest event's fetch time: "last updated" must not claim more than every event has.
        updatedAt = updatedAt === null ? cached.fetchedAt : Math.min(updatedAt, cached.fetchedAt);
        if (inflight.has(`matches:${requestKey(r, program)}`)) refreshing = true;
      } else loading = true;
    }
    return { matches, loading, error, updatedAt, refreshing };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version, program]);

  return { ...state, refreshing: state.refreshing || refreshPending, refresh };
}

/** Official rankings per event code. An event with no rankings yet (or a failed fetch) is simply absent/empty. */
export function useEventRankings(requests: EventRequest[]): ReadonlyMap<string, EventRanking[]> {
  return useEventRankingsStatus(requests).rankings;
}

/** `useEventRankings` plus `loading` (true until each event has answered once) — for pages that must not reorder when the ranks arrive. */
export function useEventRankingsStatus(requests: EventRequest[]): { rankings: ReadonlyMap<string, EventRanking[]>; loading: boolean; error: boolean } {
  const key = keyOf(requests);
  const program = useProgram();
  const [version, setVersion] = useState(0);

  useEffect(() => {
    for (const r of parseKey(key)) {
      const k = requestKey(r, program);
      const cached = rankingsCache.get(k);
      if ((cached && cached.expires > Date.now()) || inflight.has(`rank:${k}`)) continue;
      inflight.add(`rank:${k}`);
      getRankingsForEvent(r.code, r.season, program)
        .then((res) => rankingsCache.set(k, { data: res.ok ? res.data : [], expires: Date.now() + RANKING_TTL_MS, failed: !res.ok }))
        .catch(() => rankingsCache.set(k, { data: [], expires: Date.now() + RANKING_TTL_MS, failed: true }))
        .finally(() => {
          inflight.delete(`rank:${k}`);
          setVersion((v) => v + 1);
        });
    }
  }, [key, program]);

  return useMemo(() => {
    const byEvent = new Map<string, EventRanking[]>();
    let loading = false;
    let error = false;
    for (const r of parseKey(key)) {
      const cached = rankingsCache.get(requestKey(r, program));
      if (cached && cached.data.length > 0) byEvent.set(r.code, cached.data);
      if (!cached) loading = true;
      else if (cached.failed) error = true;
    }
    return { rankings: byEvent as ReadonlyMap<string, EventRanking[]>, loading, error };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version, program]);
}
