"use client";

import { useEffect, useState } from "react";
import { authedApi } from "@/lib/api-client";
import { publicConfigOnce } from "@/lib/memberships/client";
import type { JobSummary } from "@/lib/server/account-deletion/job";

/**
 * The browser side of account deletion: the kill switch (learned once per page load from the public config route, shared with the memberships switch: one fetch) and one
 * function per server route. While the switch is OFF or unknown nothing renders and nothing is read.
 */
let enabledPromise: Promise<boolean> | null = null;
let knownEnabled = false;

export function accountDeletionEnabled(): Promise<boolean> {
  if (!enabledPromise) {
    enabledPromise = publicConfigOnce().then((json) => {
      knownEnabled = json?.accountDeletionEnabled === true;
      return knownEnabled;
    });
  }
  return enabledPromise;
}

/** Test hook: forget the answer, or set it. */
export function resetAccountDeletionEnabled(value?: boolean): void {
  enabledPromise = value === undefined ? null : Promise.resolve(value);
  knownEnabled = value === true;
}

/** The kill switch as a hook: false until the answer arrives. */
export function useAccountDeletionEnabled(): boolean {
  const [on, setOn] = useState(() => knownEnabled);
  useEffect(() => {
    let alive = true;
    void accountDeletionEnabled().then((v) => {
      if (alive) setOn(v);
    });
    return () => {
      alive = false;
    };
  }, []);
  return on;
}

const post = <T>(path: string, body: Record<string, unknown>) => authedApi<T>(path, { method: "POST", body, timeoutMs: 25_000 });

export type DeletionJobRow = Pick<JobSummary, "opaqueId" | "status" | "step" | "startedAt" | "updatedAt" | "notBeforeMs" | "sweepLoops" | "runs" | "lastError" | "requestedBy">;

export type MyDeletionRequest = { status: "pending" | "denied"; requestedAt: number; decidedAt: number | null };
export type AccountRequestRow = { uid: string; requestedAt: number };
export type RelinkRequestRow = { uid: string; name: string; email: string; requestedAt: number; status: "pending" | "running" | "stalled" };
export type MyRelink = { found: boolean; relink: { status: "pending" | "denied" | "running" | "stalled"; requestedAt: number; decidedAt: number | null } | null };

export const deletionApi = {
  /** The person asks for their account to be deleted (the caller re-authenticates first): `requested` (an admin approves) or `started` (nobody could approve). */
  deleteMyAccount: (confirm: string) => post<{ status: "requested" | "started" }>("/api/account/delete", { action: "request", confirm }),
  /** The person's own request, if any (one server read). */
  myRequest: () => post<{ request: MyDeletionRequest | null }>("/api/account/delete", { action: "status" }),
  cancelMyRequest: () => post<{ cancelled: boolean }>("/api/account/delete", { action: "cancel" }),
  /** T-022: a former account with this verified email (yes or no) and the person's own restore request. */
  myRelink: () => post<MyRelink>("/api/account/delete", { action: "relink-status" }),
  requestRelink: () => post<{ status: string }>("/api/account/delete", { action: "relink-request" }),
  cancelRelink: () => post<{ cancelled: boolean }>("/api/account/delete", { action: "relink-cancel" }),
  list: () => post<{ jobs: DeletionJobRow[] }>("/api/platform/account-deletions", { action: "list" }),
  start: (uid: string) => post<{ status: string }>("/api/platform/account-deletions", { action: "start", uid }),
  resume: (opaqueId: string) => post<{ status: string; done?: boolean }>("/api/platform/account-deletions", { action: "resume", opaqueId }),
};

/** T-025: a verified team admin's Account requests tab. */
export const accountRequestsApi = {
  list: (program: string, teamId: string) => post<{ requests: AccountRequestRow[]; relinks: RelinkRequestRow[] }>("/api/team/account-requests", { program, teamId, action: "list" }),
  approveRelink: (program: string, teamId: string, uid: string) => post<{ status: "relinked" | "running" }>("/api/team/account-requests", { program, teamId, action: "approve-relink", uid }),
  denyRelink: (program: string, teamId: string, uid: string) => post<{ status: "denied" }>("/api/team/account-requests", { program, teamId, action: "deny-relink", uid }),
  approve: (program: string, teamId: string, uid: string) => post<{ status: "started" }>("/api/team/account-requests", { program, teamId, action: "approve", uid }),
  deny: (program: string, teamId: string, uid: string) => post<{ status: "denied" }>("/api/team/account-requests", { program, teamId, action: "deny", uid }),
  deleteMember: (program: string, teamId: string, uid: string, confirm: string) => post<{ status: "started" | "removed" }>("/api/team/account-requests", { program, teamId, action: "delete-member", uid, confirm }),
};
