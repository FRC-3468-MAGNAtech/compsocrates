"use client";

import { useState } from "react";
import { Bot } from "lucide-react";
import { cn } from "@/lib/utils";
import { initialsOf } from "@/lib/profile/model";
import { presetById, type AvatarChoice } from "@/lib/profile/config";
import { useResolvedAvatar } from "@/lib/avatar/use-avatar";
import { AVATAR_ICON_GLYPHS as PRESET_ICONS } from "@/components/ui/avatar-icons";

const SIZE_CLASSES = {
  sm: { box: "h-8 w-8 text-xs", icon: "h-4 w-4", px: 32 },
  md: { box: "h-10 w-10 text-sm", icon: "h-5 w-5", px: 40 },
  lg: { box: "h-14 w-14 text-lg", icon: "h-7 w-7", px: 56 },
  /** The profile header. */
  xl: { box: "h-24 w-24 text-3xl", icon: "h-12 w-12", px: 96 },
} as const;

/**
 * A member's picture, the ONE component for both programs. With no `avatar` it is the initials-on-gradient disc it always was. `lib/avatar/model.ts`
 * `resolveAvatar` decides what else: the Google picture or a preset glyph the person chose, else the initials (T-024: no uploaded photos).
 * A picture that will not load falls back to the initials. Images load lazily with
 * their size set (no layout shift) and the alt text is the person's name.
 */
export function Avatar({
  name,
  color,
  className,
  size = "md",
  avatar,
}: {
  name: string;
  color?: string;
  className?: string;
  size?: keyof typeof SIZE_CLASSES;
  avatar?: AvatarChoice | null;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const resolved = useResolvedAvatar(avatar);
  const sizes = SIZE_CLASSES[size];
  const base = cn("flex shrink-0 items-center justify-center overflow-hidden rounded-full font-semibold text-white shadow-inner", sizes.box, className);
  const gradient = `linear-gradient(135deg, ${color ?? "var(--color-primary)"}, var(--color-accent))`;

  if (resolved.kind === "google" && failedUrl !== resolved.url) {
    return (
      <div className={base} data-avatar={resolved.kind} style={{ background: gradient }}>
        {/* A plain <img>: a Google-hosted picture, so Next's image optimizer has nothing to add. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={resolved.url}
          alt={name}
          width={sizes.px}
          height={sizes.px}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          draggable={false}
          className="h-full w-full object-cover"
          onError={() => setFailedUrl(resolved.url)}
        />
      </div>
    );
  }

  const preset = resolved.kind === "preset" ? presetById(resolved.presetId) : null;
  if (preset) {
    const Icon = PRESET_ICONS[preset.icon] ?? Bot;
    return (
      <div className={base} data-avatar={`preset:${preset.id}`} style={{ background: `linear-gradient(135deg, ${preset.from}, ${preset.to})` }}>
        <Icon className={sizes.icon} aria-hidden />
      </div>
    );
  }

  if (resolved.kind === "custom") {
    // T-262: the person's own picture: their glyph in their color on their background (data colors, not theme tokens).
    const Icon = PRESET_ICONS[resolved.icon] ?? Bot;
    return (
      <div className={base} data-avatar={`custom:${resolved.icon}`} style={{ background: resolved.background2 ? `linear-gradient(135deg, ${resolved.background}, ${resolved.background2})` : resolved.background, color: resolved.color }}>
        <Icon className={sizes.icon} aria-hidden />
      </div>
    );
  }

  return (
    <div className={base} data-avatar="initials" style={{ background: gradient }}>
      {initialsOf(name)}
    </div>
  );
}
