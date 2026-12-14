// P25: member profiles — the one place their tunable constants live.

export type ProfileVisibility = "public" | "private";

/**
 * What a member's profile is until they choose: visible to teammates ("public" is public WITHIN the account,
 * never to the internet). Change this one constant to flip the default for everyone who hasn't saved a profile.
 * (Team admins see every profile of their own team whatever this says — see profileAccess().)
 */
export const DEFAULT_PROFILE_VISIBILITY: ProfileVisibility = "public";

export const BIO_MAX = 280;
export const PRONOUNS_MAX = 30;
export const DISPLAY_NAME_MAX = 40;

/** How many recent practice sessions the profile lists. */
export const RECENT_SESSIONS_SHOWN = 5;

/** Event Veteran: events attended. */
export const EVENT_VETERAN_EVENTS = 3;

/** The streak that earns the streak badge, in days. */
export const STREAK_BADGE_DAYS = 5;

export type AvatarType = "google" | "initials" | "preset";
export type AvatarChoice = { type: AvatarType; value: string };

export const DEFAULT_AVATAR: AvatarChoice = { type: "initials", value: "" };

/**
 * The preset avatars: a gradient and a glyph, drawn in the browser (no uploads, no files). `icon` names a glyph the
 * Avatar component knows (components/profile/profile-avatar.tsx); the ids are what is stored, so keep them stable.
 */
export const AVATAR_PRESETS: { id: string; label: string; from: string; to: string; icon: string }[] = [
  { id: "bot", label: "Robot", from: "#06b6d4", to: "#3b82f6", icon: "bot" },
  { id: "gear", label: "Gear", from: "#f59e0b", to: "#ef4444", icon: "cog" },
  { id: "bolt", label: "Bolt", from: "#eab308", to: "#f97316", icon: "zap" },
  { id: "rocket", label: "Rocket", from: "#8b5cf6", to: "#ec4899", icon: "rocket" },
  { id: "target", label: "Target", from: "#ef4444", to: "#be123c", icon: "target" },
  { id: "eye", label: "Eye", from: "#10b981", to: "#0ea5e9", icon: "eye" },
  { id: "trophy", label: "Trophy", from: "#facc15", to: "#d97706", icon: "trophy" },
  { id: "star", label: "Star", from: "#a78bfa", to: "#6366f1", icon: "star" },
  { id: "flame", label: "Flame", from: "#fb923c", to: "#dc2626", icon: "flame" },
  { id: "leaf", label: "Leaf", from: "#84cc16", to: "#059669", icon: "leaf" },
  { id: "wave", label: "Wave", from: "#38bdf8", to: "#4f46e5", icon: "waves" },
  { id: "moon", label: "Moon", from: "#64748b", to: "#1e293b", icon: "moon" },
  // T-261: many more presets: animals and paws first, then everything else.
  { id: "red-panda", label: "Red Panda", from: "#ea580c", to: "#7c2d12", icon: "panda" },
  { id: "panda", label: "Panda", from: "#e5e7eb", to: "#374151", icon: "panda" },
  { id: "paw", label: "Paw", from: "#f472b6", to: "#a855f7", icon: "paw" },
  { id: "paw-amber", label: "Amber Paw", from: "#fbbf24", to: "#b45309", icon: "paw" },
  { id: "cat", label: "Cat", from: "#f97316", to: "#9a3412", icon: "cat" },
  { id: "dog", label: "Dog", from: "#d6a26b", to: "#78350f", icon: "dog" },
  { id: "rabbit", label: "Rabbit", from: "#fda4af", to: "#e11d48", icon: "rabbit" },
  { id: "squirrel", label: "Squirrel", from: "#c2410c", to: "#57534e", icon: "squirrel" },
  { id: "bird", label: "Bird", from: "#22d3ee", to: "#2563eb", icon: "bird" },
  { id: "fish", label: "Fish", from: "#2dd4bf", to: "#0369a1", icon: "fish" },
  { id: "turtle", label: "Turtle", from: "#4ade80", to: "#166534", icon: "turtle" },
  { id: "snail", label: "Snail", from: "#d9f99d", to: "#65a30d", icon: "snail" },
  { id: "rat", label: "Rat", from: "#a8a29e", to: "#44403c", icon: "rat" },
  { id: "bug", label: "Bug", from: "#f87171", to: "#1f2937", icon: "bug" },
  // T-384: drawn for this list (the icon set has no bat or bee), components/ui/custom-glyphs.ts
  { id: "bat", label: "Bat", from: "#7c3aed", to: "#111827", icon: "bat" },
  { id: "bee", label: "Bee", from: "#facc15", to: "#78350f", icon: "bee" },
  { id: "shell", label: "Shell", from: "#fecaca", to: "#f472b6", icon: "shell" },
  { id: "feather", label: "Feather", from: "#93c5fd", to: "#6d28d9", icon: "feather" },
  { id: "bone", label: "Bone", from: "#f5f5f4", to: "#a8a29e", icon: "bone" },
  { id: "heart", label: "Heart", from: "#fb7185", to: "#be123c", icon: "heart" },
  { id: "music", label: "Music", from: "#c084fc", to: "#4338ca", icon: "music" },
  { id: "gamepad", label: "Gamepad", from: "#34d399", to: "#1d4ed8", icon: "gamepad" },
  { id: "ghost", label: "Ghost", from: "#cbd5e1", to: "#6366f1", icon: "ghost" },
  { id: "crown", label: "Crown", from: "#fde047", to: "#ca8a04", icon: "crown" },
  { id: "sun", label: "Sun", from: "#fde68a", to: "#f59e0b", icon: "sun" },
  { id: "snowflake", label: "Snowflake", from: "#bae6fd", to: "#0284c7", icon: "snowflake" },
  { id: "flower", label: "Flower", from: "#f9a8d4", to: "#db2777", icon: "flower" },
  { id: "clover", label: "Clover", from: "#86efac", to: "#15803d", icon: "clover" },
  { id: "tree", label: "Tree", from: "#4ade80", to: "#14532d", icon: "tree" },
  { id: "mountain", label: "Mountain", from: "#94a3b8", to: "#0f766e", icon: "mountain" },
  { id: "rainbow", label: "Rainbow", from: "#f43f5e", to: "#8b5cf6", icon: "rainbow" },
  { id: "anchor", label: "Anchor", from: "#38bdf8", to: "#1e3a8a", icon: "anchor" },
  { id: "atom", label: "Atom", from: "#22d3ee", to: "#7c3aed", icon: "atom" },
  { id: "brain", label: "Brain", from: "#f0abfc", to: "#c026d3", icon: "brain" },
  { id: "cpu", label: "Chip", from: "#10b981", to: "#065f46", icon: "cpu" },
  { id: "wrench", label: "Wrench", from: "#9ca3af", to: "#374151", icon: "wrench" },
  { id: "puzzle", label: "Puzzle", from: "#facc15", to: "#16a34a", icon: "puzzle" },
  { id: "telescope", label: "Telescope", from: "#818cf8", to: "#1e1b4b", icon: "telescope" },
  { id: "camera", label: "Camera", from: "#a1a1aa", to: "#18181b", icon: "camera" },
  { id: "palette", label: "Palette", from: "#fb923c", to: "#db2777", icon: "palette" },
  { id: "book", label: "Book", from: "#fca5a5", to: "#991b1b", icon: "book" },
  { id: "plane", label: "Plane", from: "#7dd3fc", to: "#4f46e5", icon: "plane" },
  { id: "medal", label: "Medal", from: "#fcd34d", to: "#b91c1c", icon: "medal" },
  { id: "shield", label: "Shield", from: "#60a5fa", to: "#1e40af", icon: "shield" },
  { id: "swords", label: "Swords", from: "#f87171", to: "#450a0a", icon: "swords" },
  { id: "wand", label: "Wand", from: "#e879f9", to: "#6d28d9", icon: "wand" },
  { id: "sparkles", label: "Sparkles", from: "#fef08a", to: "#ec4899", icon: "sparkles" },
  { id: "gem", label: "Gem", from: "#67e8f9", to: "#0e7490", icon: "gem" },
  { id: "dice", label: "Dice", from: "#f472b6", to: "#7e22ce", icon: "dice" },
  { id: "coffee", label: "Coffee", from: "#d6a26b", to: "#451a03", icon: "coffee" },
  { id: "pizza", label: "Pizza", from: "#fcd34d", to: "#dc2626", icon: "pizza" },
  { id: "cookie", label: "Cookie", from: "#e7b882", to: "#92400e", icon: "cookie" },
  { id: "donut", label: "Donut", from: "#f9a8d4", to: "#a16207", icon: "donut" },
  { id: "cherry", label: "Cherry", from: "#fb7185", to: "#9f1239", icon: "cherry" },
  { id: "carrot", label: "Carrot", from: "#fdba74", to: "#ea580c", icon: "carrot" },
];

/** A glyph's name in the "make your own" picker when it is not the label of the first preset that uses it. */
const ICON_LABELS: Record<string, string> = { panda: "Panda" };

/**
 * Every glyph a picture can use (the presets above and T-262's own pictures): `id` is what is stored (lowercase letters and digits, at most 10, no hyphen:
 * a custom value is `<icon>-<background>-<color>`), `label` what the picker says. The Avatar component draws each id (components/ui/avatar-icons.ts).
 */
export const AVATAR_ICONS: { id: string; label: string }[] = [
  ...[...new Map(AVATAR_PRESETS.map((p) => [p.icon, p.label] as const)).entries()].map(([id, label]) => ({ id, label: ICON_LABELS[id] ?? label })),
];
export const AVATAR_ICON_IDS: readonly string[] = AVATAR_ICONS.map((i) => i.id);

export const presetById = (id: string) => AVATAR_PRESETS.find((p) => p.id === id) ?? null;
