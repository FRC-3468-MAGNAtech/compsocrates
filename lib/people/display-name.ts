import { DELETED_ACCOUNT_NAME, isDeletedAccountId, isReplacementName } from "@/lib/deletion/constants";

/** The text shown where a person is looked up by uid and the roster no longer has them (they left, or they never were on this device's roster). */
export const FORMER_MEMBER_NAME = "Former member";

/**
 * ONE way to turn a uid into a name for display. A person on the roster shows their name; a deleted account shows "Former member"; any other uid the
 * roster cannot resolve shows `fallback`. It NEVER returns the uid or an opaque id, because both identify a row to anyone who sees them.
 */
/**
 * T-324: the name shown for a person: their preferred name when they set one, else their (legal) name. The legal `name` stays what is stored and matched (entries'
 * `scoutName`, assignments), so only what is SHOWN changes. Admins see the legal name where it matters (Team Management, exports).
 */
export function shownName(person: { name: string; preferredName?: string | null }): string {
  const preferred = typeof person.preferredName === "string" ? person.preferredName.trim() : "";
  return preferred || person.name;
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
