"use client";

import { resolveAvatar, type ResolvedAvatar } from "@/lib/avatar/model";
import type { AvatarChoice } from "@/lib/profile/config";

/** What the shared Avatar draws for this choice (T-024: there are no uploaded photos, so every viewer sees the same picture). */
export function useResolvedAvatar(avatar: AvatarChoice | null | undefined): ResolvedAvatar {
  return resolveAvatar({ avatar });
}
