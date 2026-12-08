import { sanitizeDisplayName } from "@/lib/profile/model";

/**
 * T-236: one name per person in both programs (owner decision 2026-12-08). Pure: no Firebase.
 *
 * THE RULE: the shared profile's display name (`profiles/{uid}.displayName`) when set; else the default program's account name (its user document's `displayName`, then
 * `name`); else the other program's account name. A person with only the other program's account and no shared display name keeps their own name.
 *
 * The name is stored on each program's user document (the field the roster already reads), so People, profiles and every roster show it without an extra read per member.
 * `identityWrites` says what to write so that every EXISTING document carries the one name, and the other program's document the sign-in email. Nothing is written for a
 * document that does not exist, and nothing for a value that is already right.
 */

/** What the server read for one person. `null`: that document does not exist. */
export type IdentityState = {
  /** `profiles/{uid}.displayName` (null when there is no profile document). */
  sharedDisplayName: string | null;
  /** The default program's user document: `displayName` and `name` as stored. */
  root: { displayName: string; name: string } | null;
  /** The other program's user document: `name` and `email` as stored. */
  other: { name: string; email: string } | null;
};

export type IdentityWrites = {
  /** `profiles/{uid}`: only `displayName`, only when the profile exists and already has a display name. */
  profile?: { displayName: string };
  /** The default program's user document. */
  root?: { displayName: string };
  /** The other program's user document. */
  other?: { name?: string; email?: string };
};

const clean = (value: string | null | undefined): string => sanitizeDisplayName(typeof value === "string" ? value : "");

/** The one name of a person, by the rule above ("" when no document has one). */
export function oneName(state: IdentityState): string {
  return clean(state.sharedDisplayName) || clean(state.root?.displayName) || clean(state.root?.name) || clean(state.other?.name);
}

/**
 * What to write. `email`: the sign-in email from the verified token (null: leave the stored one). `newName`: a name the person just chose in either program; it becomes the
 * one name (written to the shared profile too when that has a display name, so the rule keeps choosing it). An empty `newName` is ignored.
 */
export function identityWrites(state: IdentityState, input: { email?: string | null; newName?: string | null } = {}): IdentityWrites {
  const chosen = clean(input.newName);
  const name = chosen || oneName(state);
  const out: IdentityWrites = {};
  if (chosen && state.sharedDisplayName !== null && clean(state.sharedDisplayName) !== "" && state.sharedDisplayName !== chosen) out.profile = { displayName: chosen };
  if (name && state.root && state.root.displayName !== name) out.root = { displayName: name };
  if (state.other) {
    const other: NonNullable<IdentityWrites["other"]> = {};
    if (name && state.other.name !== name) other.name = name;
    const email = typeof input.email === "string" ? input.email.trim() : "";
    if (email && state.other.email !== email) other.email = email;
    if (Object.keys(other).length > 0) out.other = other;
  }
  return out;
}

export const hasIdentityWrites = (writes: IdentityWrites): boolean => !!(writes.profile || writes.root || writes.other);
