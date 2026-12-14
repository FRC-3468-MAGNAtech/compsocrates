import { describe, expect, it } from "vitest";
import { customAvatarValue, DEFAULT_OWN_PICTURE, parseCustomAvatar } from "@/lib/avatar/custom";
import { resolveAvatar } from "@/lib/avatar/model";
import { AVATAR_ICON_IDS, AVATAR_PRESETS, presetById } from "@/lib/profile/config";
import { parseAvatar } from "@/lib/profile/model";
import { AVATAR_ICON_GLYPHS } from "@/components/ui/avatar-icons";

// The value pattern firestore.rules accepts for a preset choice (validAvatar and ftc_validAvatar).
const RULES_PRESET_VALUE = /^[a-z0-9-]{1,24}$/;

describe("T-261 presets", () => {
  it("has many more presets, animals and paws included, each with a unique id the rules accept", () => {
    expect(AVATAR_PRESETS.length).toBeGreaterThanOrEqual(60);
    const ids = AVATAR_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(RULES_PRESET_VALUE);
    for (const id of ["red-panda", "panda", "paw", "cat", "dog", "bird", "fish", "rabbit"]) expect(presetById(id)).not.toBeNull();
  });
  it("every icon a preset uses has a glyph, and no preset id reads as an own picture", () => {
    for (const icon of AVATAR_ICON_IDS) expect(AVATAR_ICON_GLYPHS[icon], icon).toBeDefined();
    for (const p of AVATAR_PRESETS) expect(parseCustomAvatar(p.id)).toBeNull();
  });
  it("the first twelve presets keep their ids (they are stored)", () => {
    expect(AVATAR_PRESETS.slice(0, 12).map((p) => p.id)).toEqual(["bot", "gear", "bolt", "rocket", "target", "eye", "trophy", "star", "flame", "leaf", "wave", "moon"]);
  });
});

describe("T-262 own pictures", () => {
  it("a black star round-trips, and fits the rules for every icon", () => {
    const value = customAvatarValue({ icon: "star", background: "#7C3AED", color: "#000000" });
    expect(value).toBe("star-7c3aed-000000");
    expect(parseCustomAvatar(value!)).toEqual({ icon: "star", background: "#7c3aed", color: "#000000" });
    for (const icon of AVATAR_ICON_IDS) expect(customAvatarValue({ icon, background: "#ffffff", color: "#000000" })).toMatch(RULES_PRESET_VALUE);
  });
  it("refuses an unknown icon or a color that is not six-digit hex", () => {
    expect(customAvatarValue({ icon: "nope", background: "#000000", color: "#ffffff" })).toBeNull();
    expect(customAvatarValue({ icon: "star", background: "red", color: "#ffffff" })).toBeNull();
    expect(parseCustomAvatar("nope-000000-ffffff")).toBeNull();
    expect(parseCustomAvatar("star-00000-ffffff")).toBeNull();
  });
  it("is kept by parseAvatar and drawn as a custom picture", () => {
    const choice = { type: "preset" as const, value: customAvatarValue(DEFAULT_OWN_PICTURE)! };
    expect(parseAvatar(choice)).toEqual(choice);
    expect(resolveAvatar({ avatar: choice })).toEqual({ kind: "custom", icon: "star", background: "#facc15", color: "#000000" });
    expect(parseAvatar({ type: "preset", value: "nope-000000-ffffff" })).toEqual({ type: "initials", value: "" });
  });
});

describe("T-381 gradient pictures and T-384 bat and bee", () => {
  it("stores a gradient in three-digit colors within the rules' 24 characters and reads it back", () => {
    const value = customAvatarValue({ icon: "snowflake", background: "#ffcc00", background2: "#ea580c", color: "#000000" });
    expect(value).toBe("snowflake-fc0-e51-000");
    expect(value!.length).toBeLessThanOrEqual(24);
    expect(value).toMatch(RULES_PRESET_VALUE);
    expect(parseCustomAvatar(value!)).toEqual({ icon: "snowflake", background: "#ffcc00", background2: "#ee5511", color: "#000000" });
    expect(resolveAvatar({ avatar: { type: "preset", value: value! } })).toMatchObject({ kind: "custom", background2: "#ee5511" });
    expect(parseAvatar({ type: "preset", value: value! })).toEqual({ type: "preset", value: value! });
  });

  it("a solid picture is stored as before", () => {
    expect(customAvatarValue({ ...DEFAULT_OWN_PICTURE, background2: null })).toBe("star-facc15-000000");
    expect(parseCustomAvatar("star-facc15-000000")).toEqual({ icon: "star", background: "#facc15", color: "#000000" });
    expect(parseCustomAvatar("nope-fc0-e51-000")).toBeNull();
  });

  it("bat and bee are presets with their own glyphs, usable in Make your own", () => {
    for (const id of ["bat", "bee"]) {
      expect(presetById(id)?.icon).toBe(id);
      expect(AVATAR_ICON_GLYPHS[id]).toBeDefined();
      expect(AVATAR_ICON_IDS).toContain(id);
    }
  });
});
