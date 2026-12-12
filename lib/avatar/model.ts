import { presetById, type AvatarChoice } from "@/lib/profile/config";
import { isGoogleAvatarUrl } from "@/lib/profile/model";
import { parseCustomAvatar, type CustomAvatar } from "@/lib/avatar/custom";

// The avatar a person chose (`avatar: { type, value }` on their profile and account documents): initials, a preset, or their Google picture. Pure.
// T-024 (owner decision 2026-12-08): uploaded profile pictures were removed completely; nothing here reads or writes an uploaded photo.

export type ResolvedAvatar =
  | { kind: "google"; url: string }
  | { kind: "preset"; presetId: string }
  | ({ kind: "custom" } & CustomAvatar)
  | { kind: "initials" };

/** Which picture to draw: the Google picture, preset or own picture (T-262) the person chose, else their initials. */
export function resolveAvatar(input: { avatar?: AvatarChoice | null }): ResolvedAvatar {
  const a = input.avatar;
  if (a?.type === "google" && isGoogleAvatarUrl(a.value)) return { kind: "google", url: a.value };
  if (a?.type === "preset" && presetById(a.value)) return { kind: "preset", presetId: a.value };
  const custom = a?.type === "preset" ? parseCustomAvatar(a.value) : null;
  if (custom) return { kind: "custom", ...custom };
  return { kind: "initials" };
}

/** What is written to a Firestore `avatar` field: a copy of the choice, written exactly as before uploads were removed (T-024: there is nothing attached to strip). */
export function plainAvatar(avatar: AvatarChoice): AvatarChoice {
  return { ...avatar };
}
