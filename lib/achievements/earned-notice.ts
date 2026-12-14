import type { ProgramId } from "@/config/programs/types";

// T-322: tell a person when they earn an achievement, the way a new assignment is announced (a popup at the top of the screen). Progress is computed only where
// the page already reads it (the Achievements page and your own profile), so the popup shows there, with no read of its own (owner's choice, 2026-12-13).
// The "seen" list is per browser (localStorage). The first time a browser sees the person's achievements it only records them: a new device does not announce
// everything ever earned (as assignments skip old publishes). Pure apart from nothing: the component does the storage.

export type EarnedAchievement = { key: string; name: string };

/**
 * A stable key across pages for one program's item: a built-in by its id (one card for every program), a team's own achievement by program and id. This is the id
 * the combined Achievements page already gives its items (`combinedItems`), so that page uses its ids as they are.
 */
export function earnedKey(item: { id: string; builtin: boolean }, program: ProgramId): string {
  return item.builtin ? item.id : `${program}:${item.id}`;
}

/**
 * What to announce and what to store. `seen` null means this browser never stored a list for the person: nothing is announced and every earned key is stored
 * as the starting point. Otherwise the earned ones not seen are announced; they are stored when the person closes or follows the popup.
 */
export function pendingEarned(earned: readonly EarnedAchievement[], seen: readonly string[] | null): { announce: EarnedAchievement[]; baseline: string[] | null } {
  if (seen === null) return { announce: [], baseline: earned.map((e) => e.key) };
  const known = new Set(seen);
  return { announce: earned.filter((e) => !known.has(e.key)), baseline: null };
}

/** The stored list after the person saw `announced`. */
export const afterSeen = (seen: readonly string[] | null, announced: readonly EarnedAchievement[]): string[] => [...new Set([...(seen ?? []), ...announced.map((a) => a.key)])];

/** The popup's lines: the first achievement by name, and how many more. */
export function earnedNoticeText(announce: readonly EarnedAchievement[]): { title: string; detail: string } | null {
  if (announce.length === 0) return null;
  const more = announce.length - 1;
  return { title: "Achievement earned", detail: more > 0 ? `${announce[0].name} and ${more} more` : announce[0].name };
}

/** Reads a stored list; anything that is not a list of strings counts as none. */
export function parseSeen(raw: string | null): string[] | null {
  if (raw === null) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) && v.every((x) => typeof x === "string") ? v : null;
  } catch {
    return null;
  }
}
