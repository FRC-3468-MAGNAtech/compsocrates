import { createLucideIcon } from "lucide-react";

// T-384: glyphs the icon set does not have, drawn in its style (24 x 24, 2px round strokes) so they sit with the others in the profile picture presets.

/** A bat with its wings spread. */
export const BatGlyph = createLucideIcon("bat", [
  ["ellipse", { cx: "12", cy: "12.5", rx: "2", ry: "3.5", key: "body" }],
  ["path", { d: "m10.6 9.6-.6-2.6 1.4 1.3h1.2L14 7l-.6 2.6", key: "ears" }],
  ["path", { d: "M10 11.5C8 9.5 5 8.6 2 9.5c1.4 1 2 2.6 2 4.2 1.1-.9 2.6-1.1 3.8-.4.4-1.1 1.2-1.8 2.2-1.8", key: "left-wing" }],
  ["path", { d: "M14 11.5c2-2 5-2.9 8-2-1.4 1-2 2.6-2 4.2-1.1-.9-2.6-1.1-3.8-.4-.4-1.1-1.2-1.8-2.2-1.8", key: "right-wing" }],
]);

/** A bee: a striped body, two wings, antennae and a stinger. */
export const BeeGlyph = createLucideIcon("bee", [
  ["ellipse", { cx: "12", cy: "14.5", rx: "4", ry: "5.5", key: "body" }],
  ["path", { d: "M8.3 12.5h7.4", key: "stripe-1" }],
  ["path", { d: "M8.3 16h7.4", key: "stripe-2" }],
  ["path", { d: "M10.5 9.8C9 7 6 6 4.5 7.2S4 11 7.8 11.4", key: "left-wing" }],
  ["path", { d: "M13.5 9.8C15 7 18 6 19.5 7.2s.5 3.8-3.3 4.2", key: "right-wing" }],
  ["path", { d: "M10.8 9.2 9.5 6", key: "left-antenna" }],
  ["path", { d: "m13.2 9.2 1.3-3.2", key: "right-antenna" }],
  ["path", { d: "M12 20v2", key: "stinger" }],
]);
