"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { authedApi } from "@/lib/api-client";
import { summarizeUsage, type DayDoc, type UsageSummary } from "@/lib/read-meter/model";

type Loaded = { enabled: boolean; docs: { day: string; data: DayDoc | null }[] };

/**
 * The Read usage tab's data: `/api/platform/read-meter` (platform owner only, at most 15 document reads). Loaded when the tab opens and on Refresh, never on a timer.
 * `selectedDay` picks the day the breakdowns describe (null = today); the route already returns every day's whole document, so changing it reads nothing.
 */
export function useReadUsage(selectedDay: string | null = null) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    authedApi<{ enabled: boolean; days: { day: string; data: DayDoc | null }[] }>("/api/platform/read-meter").then(
      (json) => {
        if (!alive) return;
        setLoaded({ enabled: json.enabled === true, docs: json.days ?? [] });
        setError(null);
        setLoading(false);
      },
      (err: unknown) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : "Couldn't load the read usage.");
        setLoading(false);
      }
    );
    return () => {
      alive = false;
    };
  }, [attempt]);

  const refresh = useCallback(() => {
    setLoading(true);
    setAttempt((n) => n + 1);
  }, []);
  const state = useMemo<{ enabled: boolean; summary: UsageSummary } | null>(
    () => (loaded ? { enabled: loaded.enabled, summary: summarizeUsage(loaded.docs, selectedDay) } : null),
    [loaded, selectedDay]
  );
  return { state, error, loading, refresh };
}
