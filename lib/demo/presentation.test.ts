import { describe, expect, it } from "vitest";
import { ADMIN_PREVIEW_PATH, PRESENTATION_STOPS, presentationPosition, presentationStops } from "@/lib/demo/presentation";
import { isUnavailableInProgram } from "@/config/programs";
import { pageForPath } from "@/lib/page-access/pages";

describe("presentation path", () => {
  it("lists the five stops in order, ending on the Admin Panel preview", () => {
    expect(PRESENTATION_STOPS.map((s) => s.href)).toEqual(["/dashboard", "/scout", "/analytics/match-scout", "/analytics/performance-reliability", ADMIN_PREVIEW_PATH]);
  });

  it("leaves out a stop the program lacks", () => {
    for (const program of ["frc", "ftc"] as const) {
      const kept = presentationStops(program);
      expect(kept.every((s) => !isUnavailableInProgram(program, s.href))).toBe(true);
      expect(kept.length).toBe(PRESENTATION_STOPS.filter((s) => !isUnavailableInProgram(program, s.href)).length);
    }
  });

  it("finds the next stop, and none on the last or off the path", () => {
    const stops = presentationStops("frc");
    expect(presentationPosition(stops, "/dashboard")).toEqual({ index: 0, next: stops[1] });
    expect(presentationPosition(stops, "/analytics/match-scout/")?.next?.id).toBe("performance-reliability");
    expect(presentationPosition(stops, ADMIN_PREVIEW_PATH)).toEqual({ index: stops.length - 1, next: null });
    expect(presentationPosition(stops, "/people")).toBeNull();
  });

  it("never sends the Demo account to the real Admin Panel", () => {
    expect(pageForPath(ADMIN_PREVIEW_PATH)).toBeNull();
    for (const s of PRESENTATION_STOPS) expect(pageForPath(s.href)?.access ?? "open").toBe("open");
  });
});
