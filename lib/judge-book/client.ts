"use client";

import { authedApi } from "@/lib/api-client";
import type { ProgramId } from "@/config/programs/types";
import type { CardDraft } from "@/lib/judge-book/model";

/**
 * The browser side of `POST /api/team/judge-book`: how a Judge Book editor who is NOT a team admin saves (the rules let only an admin write the team document).
 * Admins keep writing the team document directly (`lib/judge-book/store.ts`).
 */
const post = <T = Record<string, unknown>>(body: Record<string, unknown>) => authedApi<T>("/api/team/judge-book", { method: "POST", body, timeoutMs: 25_000 });

export const judgeBookApi = {
  create: (program: ProgramId, teamId: string, cards: CardDraft[]) => post<{ added: number }>({ program, teamId, action: "create", cards }),
  update: (program: ProgramId, teamId: string, cardId: string, draft: CardDraft) => post({ program, teamId, action: "update", cardId, draft }),
  remove: (program: ProgramId, teamId: string, cardId: string) => post({ program, teamId, action: "delete", cardId }),
  setGuidelines: (program: ProgramId, teamId: string, awardId: string, questions: string[]) => post({ program, teamId, action: "guidelines", awardId, questions }),
};
