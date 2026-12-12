"use client";

import { useEffect, useState } from "react";
import { authedApi } from "@/lib/api-client";
import type { ProgramId } from "@/config/programs/types";
import { programHref } from "@/lib/program/paths";
import type { RecapListItem } from "@/lib/recap/plan";
import type { RecapPart } from "@/lib/recap/model";

// T-199 option 2: the browser half of recap sharing. Every call goes to `POST /api/recap/share` (server-only documents; no client rule, no listener).

export type MyShare = { id: string; excluded: string[]; sharedWithUids: string[]; linkEnabled: boolean; linkToken: string | null; updatedAt: number };
export type SharedWithMe = { id: string; ownerUid: string; ownerName: string; gameName: string; updatedAt: number };
export type SharedRecap = { ownerUid: string; ownerName: string; gameName: string; parts: RecapPart[]; updatedAt: number };
export type ShareSettings = { excluded: string[]; sharedWithUids: string[]; linkEnabled: boolean };

const call = <T>(program: ProgramId, teamId: string, body: Record<string, unknown>) => authedApi<T>("/api/recap/share", { method: "POST", body: { program, teamId, ...body } });

export const recapShareApi = {
  get: async (program: ProgramId, teamId: string, gameId: string) => (await call<{ share: MyShare | null }>(program, teamId, { action: "get", gameId })).share,
  save: async (program: ProgramId, teamId: string, recap: Pick<RecapListItem, "gameId" | "name" | "parts">, settings: ShareSettings) =>
    (await call<{ share: MyShare }>(program, teamId, { action: "save", gameId: recap.gameId, gameName: recap.name, parts: recap.parts, ...settings })).share,
  newLink: async (program: ProgramId, teamId: string, gameId: string) => (await call<{ share: MyShare }>(program, teamId, { action: "new-link", gameId })).share,
  stop: async (program: ProgramId, teamId: string, gameId: string) => {
    await call(program, teamId, { action: "stop", gameId });
  },
  refresh: async (program: ProgramId, teamId: string, recap: Pick<RecapListItem, "gameId" | "parts">) =>
    (await call<{ refreshed: boolean }>(program, teamId, { action: "refresh", gameId: recap.gameId, parts: recap.parts })).refreshed,
  sharedWithMe: async (program: ProgramId, teamId: string) => (await call<{ shares: SharedWithMe[] }>(program, teamId, { action: "shared-with-me" })).shares,
  /** The share names its own team on the server: the viewer's current team does not matter here. */
  view: async (program: ProgramId, id: string, token: string | null) =>
    (await authedApi<{ share: SharedRecap }>("/api/recap/share", { method: "POST", body: { program, action: "view", id, ...(token ? { token } : {}) } })).share,
};

/** The page a share opens: the viewer's own program prefix, the share id and (for the link) its token. */
export function shareLink(origin: string, program: ProgramId, id: string, token: string): string {
  return `${origin}${programHref(program, `/recap/shared/${encodeURIComponent(id)}`)}?t=${encodeURIComponent(token)}`;
}

// The games this browser has shared, so only those are refreshed (no call at all for a person who never shared). Stored per program, team and game, with the time of the
// last refresh call, so the server is asked at most once per 30 minutes per game from this device.
const REFRESH_EVERY_MS = 30 * 60 * 1000;
const marker = (program: ProgramId, teamId: string, gameId: string) => `cs:recap-share:${program}:${teamId}:${gameId}`;

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function markShared(program: ProgramId, teamId: string, gameId: string, shared: boolean, nowMs: number = Date.now()): void {
  const s = storage();
  if (!s) return;
  if (shared) s.setItem(marker(program, teamId, gameId), String(nowMs));
  else s.removeItem(marker(program, teamId, gameId));
}

/** The games due a refresh call: shared from this device and not asked in the last 30 minutes. */
export function gamesDueRefresh(program: ProgramId, teamId: string, gameIds: readonly string[], nowMs: number = Date.now()): string[] {
  const s = storage();
  if (!s) return [];
  return gameIds.filter((g) => {
    const at = Number(s.getItem(marker(program, teamId, g)));
    return Number.isFinite(at) && at > 0 && nowMs - at >= REFRESH_EVERY_MS;
  });
}

/** Sends a fresh copy of each shared recap when it is due (the server writes only when its copy is over 30 minutes old). A failure is quiet: the copy stays as it was. */
export function useShareRefresh(program: ProgramId, teamId: string | null, recaps: readonly RecapListItem[]): void {
  const key = recaps.map((r) => r.gameId).join("|");
  useEffect(() => {
    if (!teamId || recaps.length === 0) return;
    const due = gamesDueRefresh(program, teamId, recaps.map((r) => r.gameId));
    for (const gameId of due) {
      const recap = recaps.find((r) => r.gameId === gameId);
      if (!recap) continue;
      markShared(program, teamId, gameId, true);
      recapShareApi.refresh(program, teamId, recap).catch(() => {});
    }
    // The recaps are recomputed on every render; the game ids say when there is something new to look at.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [program, teamId, key]);
}

/** "Shared with you": read once per visit. */
export function useSharedWithMe(program: ProgramId, teamId: string | null): { shares: SharedWithMe[]; status: "loading" | "ready" | "error" } {
  const [state, setState] = useState<{ key: string; shares: SharedWithMe[]; status: "loading" | "ready" | "error" }>({ key: "", shares: [], status: "loading" });
  const key = teamId ? `${program}:${teamId}` : "";
  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;
    recapShareApi
      .sharedWithMe(program, teamId)
      .then((shares) => !cancelled && setState({ key, shares, status: "ready" }))
      .catch(() => !cancelled && setState({ key, shares: [], status: "error" }));
    return () => {
      cancelled = true;
    };
  }, [program, teamId, key]);
  if (!teamId) return { shares: [], status: "ready" };
  return state.key === key ? { shares: state.shares, status: state.status } : { shares: [], status: "loading" };
}
