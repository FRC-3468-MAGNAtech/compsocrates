import { DELETED_ACCOUNT_NAME, isDeletedAccountId, isReplacementName } from "@/lib/deletion/constants";

/** The text shown where a person is looked up by uid and the roster no longer has them (they left, or they never were on this device's roster). */
export const FORMER_MEMBER_NAME = "Former member";

/**
 * ONE way to turn a uid into a name for display. A person on the roster shows their name; a deleted account shows "Former member"; any other uid the
 * roster cannot resolve shows `fallback`. It NEVER returns the uid or an opaque id, because both identify a row to anyone who sees them.
 */
/**
 * The name shown for a person. T-324 showed a preferred name here; the owner (2026-12-14) removed it for now: the input is gone and every person shows their
 * (legal) name again. A preferred name already stored stays on the documents, unused, so bringing it back is this one function and the Account Settings input.
 */
export function shownName(person: { name: string; preferredName?: string | null }): string {
  return person.name;
}

export function personName(uid: string | null | undefined, members: readonly { uid: string; name: string; preferredName?: string | null }[], fallback: string = FORMER_MEMBER_NAME): string {
  if (!uid) return fallback;
  if (isDeletedAccountId(uid)) return DELETED_ACCOUNT_NAME;
  const found = members.find((m) => m.uid === uid);
  if (found && shownName(found).trim() !== "") return shownPersonName(shownName(found));
  return fallback;
}

/** A name as it was STORED on a row (an audit actor, a scout name): the pre-T-025 "Deleted Account" reads "Former member"; any other name is unchanged. */
export function shownPersonName(name: string): string {
  return isReplacementName(name) ? DELETED_ACCOUNT_NAME : name;
}
