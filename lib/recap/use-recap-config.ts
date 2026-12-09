"use client";

import { useCallback, useEffect, useState } from "react";
import { authedApi } from "@/lib/api-client";
import { useProgram } from "@/lib/program/context";
import { EMPTY_RECAP_CONFIG, parseRecapConfig, type RecapConfig } from "@/lib/recap/awards";
import type { RecapPayload } from "@/lib/recap/awards-draft";

// T-113: the team's manual awards and recap dates, read through the server route (the Admin SDK reads the document; there is no client rule and no listener). One read per
// visit, remembered for two minutes per program and team so the Recap list and the Awards page do not each pay for it. A failed read says so and leaves no awards or dates.

export type RecapConfigState = {
  config: RecapConfig;
  canEdit: boolean;
  status: "loading" | "ready" | "error";
  error: string | null;
  /** Adopt a config the server just returned (after a save). */
  adopt: (config: RecapConfig) => void;
  reload: () => void;
};

const TTL_MS = 2 * 60 * 1000;
type Cached = { at: number; config: RecapConfig; canEdit: boolean };
const cache = new Map<string, Cached>();
const cacheKey = (program: string, teamId: string) => `${program}:${teamId}`;

/** Test hook: forget what was read. */
export const clearRecapConfigCache = () => cache.clear();

type Answer = { teamId?: string | null; canEdit?: boolean; config?: unknown };

export function useRecapConfig(teamId: string | null, enabled = true): RecapConfigState {
  const program = useProgram();
  const key = teamId ? cacheKey(program, teamId) : "";
  const [state, setState] = useState<{ key: string; config: RecapConfig; canEdit: boolean; status: "loading" | "ready" | "error"; error: string | null }>(() => {
    const hit = key ? cache.get(key) : undefined;
    return hit && Date.now() - hit.at < TTL_MS ? { key, config: hit.config, canEdit: hit.canEdit, status: "ready", error: null } : { key, config: EMPTY_RECAP_CONFIG, canEdit: false, status: "loading", error: null };
  });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!enabled || !teamId) return;
    const hit = cache.get(key);
    if (nonce === 0 && hit && Date.now() - hit.at < TTL_MS) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setState({ key, config: hit.config, canEdit: hit.canEdit, status: "ready", error: null });
      return;
    }
    let cancelled = false;
    authedApi<Answer>("/api/team/recap-config", { method: "POST", body: { program, action: "read" } })
      .then((res) => {
        if (cancelled) return;
        const config = parseRecapConfig(res.config);
        const canEdit = res.canEdit === true;
        cache.set(key, { at: Date.now(), config, canEdit });
        setState({ key, config, canEdit, status: "ready", error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ key, config: EMPTY_RECAP_CONFIG, canEdit: false, status: "error", error: err instanceof Error ? err.message : "Couldn't load the team's awards." });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, teamId, program, key, nonce]);

  const adopt = useCallback(
    (config: RecapConfig) => {
      setState((s) => {
        if (key) cache.set(key, { at: Date.now(), config, canEdit: s.canEdit });
        return { ...s, config, status: "ready", error: null };
      });
    },
    [key],
  );
  const reload = useCallback(() => {
    if (key) cache.delete(key);
    setState((s) => ({ ...s, status: "loading" }));
    setNonce((n) => n + 1);
  }, [key]);

  // A state read for another team (the account switched) is not shown as this team's.
  if (state.key !== key) return { config: EMPTY_RECAP_CONFIG, canEdit: false, status: teamId && enabled ? "loading" : "ready", error: null, adopt, reload };
  if (!enabled || !teamId) return { config: EMPTY_RECAP_CONFIG, canEdit: false, status: "ready", error: null, adopt, reload };
  return { config: state.config, canEdit: state.canEdit, status: state.status, error: state.error, adopt, reload };
}

/** Save the whole list from the version the editor started with. The route checks the role and the version (a stale version is a 409). */
export async function saveRecapConfig(program: string, expectedVersion: number, payload: RecapPayload): Promise<RecapConfig> {
  const res = await authedApi<Answer>("/api/team/recap-config", { method: "POST", body: { program, action: "save", expectedVersion, ...payload } });
  return parseRecapConfig(res.config);
}
