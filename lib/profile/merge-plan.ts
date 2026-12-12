// T-050: the plan for the owner's one-time profile merge (scripts/merge-program-profiles.ts). Pure, so it is unit tested. Each person who has a
// profile in another program's own `profiles` collection gets ONE profile in the shared (root) collection: copied when there is none, replaced
// when the other program's copy was saved more recently, otherwise left alone. Nothing is ever deleted.

export type ProfileCopy = { uid: string; updatedAtMs: number | null; data: Record<string, unknown> };
export type MergeAction = { uid: string; action: "copy" | "replace" | "keep"; reason: string };

/** `others`: the documents of the other program's `profiles`; `shared`: the root documents found for those uids. */
export function planProfileMerge(others: readonly ProfileCopy[], shared: ReadonlyMap<string, ProfileCopy>): MergeAction[] {
  return others.map((o) => {
    const root = shared.get(o.uid);
    if (!root) return { uid: o.uid, action: "copy", reason: "no shared profile yet" };
    if (o.updatedAtMs !== null && (root.updatedAtMs === null || o.updatedAtMs > root.updatedAtMs)) return { uid: o.uid, action: "replace", reason: "the other program's copy was saved more recently" };
    return { uid: o.uid, action: "keep", reason: "the shared profile is as new or newer" };
  });
}

/** The fields a shared profile keeps (the rules allow these seven keys and no others). */
export const PROFILE_KEYS = ["teamId", "displayName", "bio", "pronouns", "avatar", "visibility", "updatedAt"] as const;

export function profileFields(data: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of PROFILE_KEYS) if (k in data) out[k] = data[k];
  return out;
}
