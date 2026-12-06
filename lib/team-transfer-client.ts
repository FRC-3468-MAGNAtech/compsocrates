"use client";

import type { ProgramId } from "@/config/programs/types";
import { authedApi } from "@/lib/api-client";

/** Every action names the program whose account it is about (the server reads that program's own team and user documents). */
const post = (body: Record<string, unknown>) => authedApi("/api/team/transfer", { method: "POST", body });

/** Starts an ownership transfer: the caller must have re-authenticated just before (lib/reauth.ts). */
export const requestOwnershipTransfer = (program: ProgramId, toUid: string, confirm: string) => post({ program, action: "request", toUid, confirm });
export const acceptOwnershipTransfer = (program: ProgramId) => post({ program, action: "accept" });
export const declineOwnershipTransfer = (program: ProgramId) => post({ program, action: "decline" });
export const cancelOwnershipTransfer = (program: ProgramId) => post({ program, action: "cancel" });

/** Platform owner only: the recovery transfer of any account of the program. */
export const forceOwnershipTransfer = (program: ProgramId, teamId: string, toUid: string, confirm: string, reason: string) => post({ program, action: "force", teamId, toUid, confirm, reason });

export type RecoveryTeam = {
  teamId: string;
  accountName: string | null;
  teamNumber: number | null;
  teamName: string | null;
  ownerUid: string | null;
  ownerName: string | null;
  admins: { uid: string; name: string; email: string }[];
};

/** The program's own accounts (platform owner only). */
export const fetchRecoveryTeams = (program: ProgramId) => authedApi<{ teams: RecoveryTeam[] }>(`/api/admin/teams?program=${encodeURIComponent(program)}`).then((r) => r.teams);
