import type { ProgramId } from "@/config/programs/types";

// T-050: which programs' stats a profile offers as buttons (one per program). Pure, so it is unit tested; `use-program-buttons.ts` does the reads.

/** What the reads found for one program: the viewer's team there and the person's (null when none, or when the rules refused the read). */
export type ProgramTeams = { program: ProgramId; viewerTeam: string | null; personTeam: string | null };

/**
 * The programs to show, in `order`: always the current one; another one only when the viewer has a team there and the person shares it (or it is
 * the viewer's own profile and they have a team there). Fewer than two means no buttons are drawn.
 */
export function profilePrograms(order: readonly ProgramId[], current: ProgramId, others: readonly ProgramTeams[], isSelf: boolean): ProgramId[] {
  const shown = new Set<ProgramId>([current]);
  for (const o of others) {
    if (!o.viewerTeam) continue;
    if (isSelf || (o.personTeam !== null && o.personTeam === o.viewerTeam)) shown.add(o.program);
  }
  return order.filter((p) => shown.has(p));
}
