import { describe, expect, it } from "vitest";
import { coachPowersIn, pageAccessDocPath } from "@/lib/server/coach-powers";

describe("coachPowersIn (T-221)", () => {
  it("is on unless the member's override says coachPowers false", () => {
    expect(coachPowersIn(undefined, "m1")).toBe(true);
    expect(coachPowersIn({ memberOverrides: {} }, "m1")).toBe(true);
    expect(coachPowersIn({ memberOverrides: { m1: { grant: [], deny: [] } } }, "m1")).toBe(true);
    expect(coachPowersIn({ memberOverrides: { m1: { grant: [], deny: [], coachPowers: false } } }, "m1")).toBe(false);
    expect(coachPowersIn({ memberOverrides: { m1: { coachPowers: false } } }, "m2")).toBe(true);
  });

  it("reads the program's own team Page Access document", () => {
    expect(pageAccessDocPath("frc", "T1")).toBe("teams/T1/settings/pageAccess");
    expect(pageAccessDocPath("ftc", "T1")).toBe("programs/ftc/teams/T1/settings/pageAccess");
  });
});
