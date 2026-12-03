import type { AchievementItem } from "./view";
import { CATEGORY_ORDER } from "./view";

// T-079: what a profile shows of another person's achievements ("best"), and the compare list behind "View all". Pure.

/** Tiles on a profile before "View all". */
export const BEST_ACHIEVEMENT_LIMIT = 6;

/** Category priority for "best": skill first (accuracy, practice scouting), then events, then plain practice volume. */
const BEST_CATEGORY_RANK: Record<string, number> = { Accuracy: 0, "Practice Scouting": 1, "Events and scouting": 2, Practice: 3 };

/**
 * A person's best earned achievements: only EARNED ones; of several tiers of the same measure (for example 10, 50 and 100 sessions) only the
 * highest earned one; ordered by category (accuracy, practice scouting, events, practice), then the harder target first, then the display order.
 * At most `limit`. No progress and no unearned achievement is ever included.
 */
export function bestEarned(items: AchievementItem[], limit: number = BEST_ACHIEVEMENT_LIMIT): AchievementItem[] {
  const position = new Map(items.map((i, n) => [i.id, n]));
  const top = new Map<string, AchievementItem>();
  for (const i of items) {
    if (!i.progress.earned) continue;
    const key = `${i.def.metric}|${i.def.scope}`;
    const held = top.get(key);
    if (!held || i.def.threshold > held.def.threshold) top.set(key, i);
  }
  return [...top.values()]
    .sort((a, b) => {
      const ca = BEST_CATEGORY_RANK[a.category] ?? CATEGORY_ORDER.length;
      const cb = BEST_CATEGORY_RANK[b.category] ?? CATEGORY_ORDER.length;
      if (ca !== cb) return ca - cb;
      if (a.def.threshold !== b.def.threshold) return b.def.threshold - a.def.threshold;
      return (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0);
    })
    .slice(0, Math.max(0, limit));
}

/** One row of the compare list: the person's earned state next to the viewer's own item for the same achievement (null when the viewer has no such one). */
export type CompareRow = { id: string; theirs: AchievementItem; mine: AchievementItem | null };

/**
 * The compare list: every achievement the person has (their order: earned ones first, then the rest in display order), each with the viewer's own
 * item for it. Achievements are matched by id (built-ins and the team's custom ones share ids across people of one team).
 */
export function compareRows(theirs: AchievementItem[], mine: AchievementItem[]): CompareRow[] {
  const mineById = new Map(mine.map((i) => [i.id, i]));
  const position = new Map(theirs.map((i, n) => [i.id, n]));
  return [...theirs]
    .sort((a, b) => {
      if (a.progress.earned !== b.progress.earned) return a.progress.earned ? -1 : 1;
      return (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0);
    })
    .map((t) => ({ id: t.id, theirs: t, mine: mineById.get(t.id) ?? null }));
}

/** "You both have it" style summary counts for the compare header. */
export function compareSummary(rows: CompareRow[]): { theirEarned: number; yourEarned: number; both: number; total: number } {
  let theirEarned = 0;
  let yourEarned = 0;
  let both = 0;
  for (const r of rows) {
    const t = r.theirs.progress.earned;
    const m = !!r.mine?.progress.earned;
    if (t) theirEarned++;
    if (m) yourEarned++;
    if (t && m) both++;
  }
  return { theirEarned, yourEarned, both, total: rows.length };
}
