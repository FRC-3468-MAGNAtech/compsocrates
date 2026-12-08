"use client";

import { useMemo } from "react";
import { useAuth } from "@/lib/auth";
import { canEditGuidelines, canEditJudgeBook } from "@/lib/judge-book/model";
import { useJudgeBook } from "@/lib/judge-book/store";
import { useEffectiveProfile } from "@/lib/page-access/store";
import { useProgram } from "@/lib/program/context";

/** The signed-in member's view of the Judge Book: the live cards plus whether they may edit (CS rules, see `canEditJudgeBook`). */
export function useJudgeBookSession() {
  const { user, profile } = useAuth();
  const teamId = profile?.teamId || null;
  const uid = user?.uid ?? null;
  const name = profile?.name ?? "";
  const actor = useMemo(() => (uid ? { uid, name } : null), [uid, name]);
  const program = useProgram();
  // A team admin writes the team document from the browser (the rules allow it); every other editor goes through the server route (T-108).
  const book = useJudgeBook(program, teamId, actor, profile?.isAdmin ? "direct" : "server");
  // T-221: the effective roles (a Team Mentor without Team Coach powers edits like a Match Scout: not at all).
  const effective = useEffectiveProfile();
  const editor = effective ? { uid, isAdmin: effective.isAdmin, primaryRole: effective.primaryRole, secondaryRoles: effective.secondaryRoles } : null;
  const canEdit = canEditJudgeBook(editor, book.grants);
  // T-109: a team admin, Team Coach or Team Mentor writes the award questions; everyone who can open the book reads them.
  const canEditGuidelinesNow = canEditGuidelines(editor);
  return { ...book, canEdit, canEditGuidelines: canEditGuidelinesNow, hasTeam: Boolean(teamId) };
}
