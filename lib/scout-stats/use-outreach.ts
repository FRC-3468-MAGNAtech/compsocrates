"use client";

import { useCallback, useEffect, useState } from "react";
import { authedApi } from "@/lib/api-client";
import { useProgram } from "@/lib/program/context";
import { EMPTY_OUTREACH_SETTINGS, parseOutreachSettings, type OutreachSettings, type OutreachWindow } from "./outreach";

export type OutreachState = {
  settings: OutreachSettings;
  canEdit: boolean;
  status: "loading" | "ready" | "error";
  error: string | null;
  /** Adopt settings the server just returned (after a save). */
  adopt: (settings: OutreachSettings) => void;
  reload: () => void;
};

/**
 * T-048: the team's outreach event windows (server route, the caller's own team; the Admin SDK reads the document, there is no client rule). A failed read says so and leaves no windows,
 * so the Guest Scout Accuracy page still shows every date. Both programs use this one hook.
 */
export function useOutreachSettings(enabled = true): OutreachState {
  const program = useProgram();
  const [state, setState] = useState<{ settings: OutreachSettings; canEdit: boolean; status: "loading" | "ready" | "error"; error: string | null }>({ settings: EMPTY_OUTREACH_SETTINGS, canEdit: false, status: "loading", error: null });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    authedApi<{ settings?: unknown; canEdit?: boolean }>(`/api/guests/outreach?program=${encodeURIComponent(program)}`)
      .then((res) => {
        if (!cancelled) setState({ settings: parseOutreachSettings(res.settings), canEdit: res.canEdit === true, status: "ready", error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ settings: EMPTY_OUTREACH_SETTINGS, canEdit: false, status: "error", error: err instanceof Error ? err.message : "Couldn't load the outreach events." });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, program, nonce]);

  const adopt = useCallback((settings: OutreachSettings) => setState((s) => ({ ...s, settings, status: "ready", error: null })), []);
  const reload = useCallback(() => {
    setState((s) => ({ ...s, status: "loading" }));
    setNonce((n) => n + 1);
  }, []);
  return { ...state, adopt, reload };
}

/** Save the whole list of windows from the version the editor started with (the route checks the role and the version). */
export async function saveOutreachWindows(program: string, expectedVersion: number, windows: OutreachWindow[]): Promise<OutreachSettings> {
  const res = await authedApi<{ settings?: unknown }>("/api/guests/outreach", { method: "PUT", body: { program, expectedVersion, windows } });
  return parseOutreachSettings(res.settings);
}
