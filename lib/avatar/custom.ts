// T-262: a picture a person makes themselves: one glyph from the shared icon list, a background color and an icon color. Pure.
//
// Stored as a preset choice (`{ type: "preset", value }`) whose value is `<icon>-<background>-<icon color>`, for example `star-7c3aed-000000` (a black
// star on purple). That value already passes the profile and user-document rules (`^[a-z0-9-]{1,24}$`), so no rules change and no new field.

import { AVATAR_ICON_IDS } from "@/lib/profile/config";

export type CustomAvatar = { icon: string; background: string; color: string };

const PATTERN = /^([a-z0-9]{1,10})-([0-9a-f]{6})-([0-9a-f]{6})$/;

const hex6 = (value: string): string | null => {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(value.trim());
  return m ? m[1].toLowerCase() : null;
};

/** The stored value for a custom picture, or null when the icon is not on the list or a color is not a six-digit hex color. */
export function customAvatarValue(input: CustomAvatar): string | null {
  const background = hex6(input.background);
  const color = hex6(input.color);
  if (!background || !color || !AVATAR_ICON_IDS.includes(input.icon)) return null;
  return `${input.icon}-${background}-${color}`;
}

/** Reads a stored custom value back ("#rrggbb" colors), or null when the value is not one (an ordinary preset id, or an unknown icon). */
export function parseCustomAvatar(value: string): CustomAvatar | null {
  const m = PATTERN.exec(value);
  if (!m || !AVATAR_ICON_IDS.includes(m[1])) return null;
  return { icon: m[1], background: `#${m[2]}`, color: `#${m[3]}` };
}

/** Where "Make your own" starts: the owner's example, a black star (on yellow). */
export const DEFAULT_OWN_PICTURE: CustomAvatar = { icon: "star", background: "#facc15", color: "#000000" };
