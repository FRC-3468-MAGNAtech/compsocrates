import { describe, expect, it } from "vitest";
import { planProfileMerge, profileFields, type ProfileCopy } from "@/lib/profile/merge-plan";

const copy = (uid: string, updatedAtMs: number | null): ProfileCopy => ({ uid, updatedAtMs, data: {} });

describe("planProfileMerge (T-050)", () => {
  it("copies a profile with no shared one, replaces an older shared one, keeps a newer or equal one", () => {
    const shared = new Map([
      ["b", copy("b", 100)],
      ["c", copy("c", 300)],
      ["d", copy("d", 200)],
      ["e", copy("e", null)],
    ]);
    const plan = planProfileMerge([copy("a", 50), copy("b", 200), copy("c", 200), copy("d", 200), copy("e", 10), copy("f", null)], shared);
    expect(plan.map((p) => [p.uid, p.action])).toEqual([
      ["a", "copy"],
      ["b", "replace"],
      ["c", "keep"],
      ["d", "keep"],
      ["e", "replace"],
      ["f", "copy"],
    ]);
  });

  it("keeps only the seven profile keys", () => {
    expect(profileFields({ teamId: "T", displayName: "N", bio: "", pronouns: "", avatar: { type: "initials", value: "N" }, visibility: "public", updatedAt: 1, extra: true })).not.toHaveProperty("extra");
  });
});
