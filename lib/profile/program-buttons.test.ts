import { describe, expect, it } from "vitest";
import { profilePrograms } from "@/lib/profile/program-buttons";

const ORDER = ["frc", "ftc"] as const;

describe("profilePrograms (T-050)", () => {
  it("always offers the current program", () => {
    expect(profilePrograms(ORDER, "ftc", [], false)).toEqual(["ftc"]);
  });

  it("offers another program only where the viewer and the person share a team", () => {
    expect(profilePrograms(ORDER, "frc", [{ program: "ftc", viewerTeam: "T1", personTeam: "T1" }], false)).toEqual(["frc", "ftc"]);
    expect(profilePrograms(ORDER, "frc", [{ program: "ftc", viewerTeam: "T1", personTeam: "T2" }], false)).toEqual(["frc"]);
    expect(profilePrograms(ORDER, "frc", [{ program: "ftc", viewerTeam: "T1", personTeam: null }], false)).toEqual(["frc"]);
    expect(profilePrograms(ORDER, "frc", [{ program: "ftc", viewerTeam: null, personTeam: null }], false)).toEqual(["frc"]);
  });

  it("offers the viewer's own other program when they have a team there", () => {
    expect(profilePrograms(ORDER, "ftc", [{ program: "frc", viewerTeam: "T9", personTeam: null }], true)).toEqual(["frc", "ftc"]);
    expect(profilePrograms(ORDER, "ftc", [{ program: "frc", viewerTeam: null, personTeam: null }], true)).toEqual(["ftc"]);
  });
});
