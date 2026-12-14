// T-262: a picture a person makes themselves: one glyph from the shared icon list, a background color and an icon color. Pure.
//
// Stored as a preset choice (`{ type: "preset", value }`) whose value is `<icon>-<background>-<icon color>`, for example `star-7c3aed-000000` (a black
// star on purple). That value already passes the profile and user-document rules (`^[a-z0-9-]{1,24}$`), so no rules change and no new field.

import { AVATAR_ICON_IDS } from "@/lib/profile/config";

// T-381: a gradient background (from `background` to `background2`, like the presets) is stored as `<icon>-<from>-<to>-<icon color>` with three-digit colors
// (`star-fc0-a50-000`): a third full color would pass the rules' 24-character limit, so a gradient picture keeps 16 shades per channel (4,096 colors).

export type CustomAvatar = { icon: string; background: string; color: string; background2?: string | null };

const PATTERN = /^([a-z0-9]{1,10})-([0-9a-f]{6})-([0-9a-f]{6})$/;
const GRADIENT_PATTERN = /^([a-z0-9]{1,10})-([0-9a-f]{3})-([0-9a-f]{3})-([0-9a-f]{3})$/;

/** "rrggbb" -> "rgb", each channel to the nearest of 16 shades. */
const hex3 = (six: string): string => [0, 2, 4].map((i) => Math.round(parseInt(six.slice(i, i + 2), 16) / 17).toString(16)).join("");
const expand = (three: string): string => `#${[...three].map((c) => c + c).join("")}`;

const hex6 = (value: string): string | null => {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(value.trim());
  return m ? m[1].toLowerCase() : null;
};

/** The stored value for a custom picture, or null when the icon is not on the list or a color is not a six-digit hex color. */
export function customAvatarValue(input: CustomAvatar): string | null {
  const background = hex6(input.background);
  const color = hex6(input.color);
  if (!background || !color || !AVATAR_ICON_IDS.includes(input.icon)) return null;
  if (input.background2) {
    const to = hex6(input.background2);
    if (!to) return null;
    return `${input.icon}-${hex3(background)}-${hex3(to)}-${hex3(color)}`;
  }
  return `${input.icon}-${background}-${color}`;
}

/** Reads a stored custom value back ("#rrggbb" colors), or null when the value is not one (an ordinary preset id, or an unknown icon). */
export function parseCustomAvatar(value: string): CustomAvatar | null {
  const m = PATTERN.exec(value);
  if (m) return AVATAR_ICON_IDS.includes(m[1]) ? { icon: m[1], background: `#${m[2]}`, color: `#${m[3]}` } : null;
  const g = GRADIENT_PATTERN.exec(value);
  if (!g || !AVATAR_ICON_IDS.includes(g[1])) return null;
  return { icon: g[1], background: expand(g[2]), background2: expand(g[3]), color: expand(g[4]) };
}

/** Where "Make your own" starts: the owner's example, a black star (on yellow). */
export const DEFAULT_OWN_PICTURE: CustomAvatar = { icon: "star", background: "#facc15", color: "#000000" };
