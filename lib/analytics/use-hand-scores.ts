"use client";

import { useEffect, useMemo, useState } from "react";
import type { HandScore } from "@/lib/analytics/official-scores";
import { officialMatchesWithHandScores } from "@/lib/analytics/hand-score-matches";
import type { OfficialMatch } from "@/lib/analytics/match-breakdown";
import { reportFirestoreError } from "@/lib/firestore-errors";
import { getHandScores } from "@/lib/official-scores";
import { useProgram } from "@/lib/program/context";

/** One read per team and event per tab (10 minutes): the hand-entered scores change rarely, and only in Admin Panel > Rescore. */
const TTL_MS = 10 * 60 * 1000;
const cache = new Map<string, { scores: HandScore[]; at: number }>();

/**
 * T-369: the events' hand-entered official scores (one document each, `officialScores/{teamId}_{event}`), by event code as given. A failed read is
 * reported and leaves that event with the API's scores only.
 */
export function useHandScores(teamId: string | null, eventCodes: readonly string[]): ReadonlyMap<string, HandScore[]> {
  const program = useProgram();
  const key = [...new Set(eventCodes)].sort().join("|");
  const [byEvent, setByEvent] = useState<{ key: string; map: ReadonlyMap<string, HandScore[]> }>({ key: "", map: new Map() });

  useEffect(() => {
    if (!teamId || key === "") return;
    let cancelled = false;
    const codes = key.split("|");
    const cacheKey = (code: string) => `${program}:${teamId}:${code}`;
    void Promise.allSettled(
      codes.map((code) => {
        const hit = cache.get(cacheKey(code));
        if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.scores);
        return getHandScores(teamId, code, program).then((scores) => {
          cache.set(cacheKey(code), { scores, at: Date.now() });
          return scores;
        });
      })
    ).then((results) => {
      if (cancelled) return;
      const map = new Map<string, HandScore[]>();
      results.forEach((r, i) => {
        if (r.status === "fulfilled") map.set(codes[i], r.value);
        else reportFirestoreError("Couldn't read the hand-entered scores", r.reason, `officialScores ${codes[i]}`);
      });
      setByEvent({ key, map });
    });
    return () => {
      cancelled = true;
    };
  }, [teamId, key, program]);

  return byEvent.key === key ? byEvent.map : EMPTY;
}

const EMPTY: ReadonlyMap<string, HandScore[]> = new Map();

/** `matches` with the events' hand-entered scores laid in where the API has none (T-369). */
export function useMatchesWithHandScores(teamId: string | null, eventCodes: readonly string[], matches: OfficialMatch[]): OfficialMatch[] {
  const scores = useHandScores(teamId, eventCodes);
  return useMemo(() => officialMatchesWithHandScores(matches, scores), [matches, scores]);
}
