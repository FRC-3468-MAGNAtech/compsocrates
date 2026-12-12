import { describe, expect, it } from "vitest";
import { AVATAR_PRESETS } from "@/lib/profile/config";
import { plainAvatar, resolveAvatar } from "./model";

const GOOGLE = "https://lh3.googleusercontent.com/a/abc=s96-c";

describe("resolveAvatar (T-024: no uploaded photos)", () => {
  it("draws the Google picture, a known preset, or the initials", () => {
    expect(resolveAvatar({ avatar: { type: "google", value: GOOGLE } })).toEqual({ kind: "google", url: GOOGLE });
    expect(resolveAvatar({ avatar: { type: "preset", value: AVATAR_PRESETS[0].id } })).toEqual({ kind: "preset", presetId: AVATAR_PRESETS[0].id });
    expect(resolveAvatar({ avatar: { type: "initials", value: "" } })).toEqual({ kind: "initials" });
    expect(resolveAvatar({ avatar: null })).toEqual({ kind: "initials" });
  });

  it("falls back to the initials for a picture that is not Google's or a preset that does not exist", () => {
    expect(resolveAvatar({ avatar: { type: "google", value: "https://evil.example/x.png" } })).toEqual({ kind: "initials" });
    expect(resolveAvatar({ avatar: { type: "preset", value: "no-such-preset" } })).toEqual({ kind: "initials" });
  });
});

describe("plainAvatar", () => {
  it("writes a copy of the choice, unchanged", () => {
    const choice = { type: "preset", value: AVATAR_PRESETS[0].id } as const;
    const out = plainAvatar(choice);
    expect(out).toEqual(choice);
    expect(out).not.toBe(choice);
  });
});
