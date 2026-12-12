import { describe, expect, it } from "vitest";
import { isPathConnected, isUnavailableInProgram } from "@/config/programs";
import { FTC_UNAVAILABLE_PATHS } from "@/config/programs/ftc";
import { analyticsNav } from "@/lib/nav";
import { resolveSidebar, type SidebarNode } from "@/lib/sidebar/resolve";

// Performance Reliability, Robot Radar, Accuracy Verification, Accuracy Compare and Match Prediction exist in BOTH programs: the same links in the sidebar section (Analytics), the tab strip and the customizer.

const PAGES = ["/analytics/performance-reliability", "/analytics/robot-radar", "/analytics/accuracy-verification", "/analytics/accuracy-compare", "/analytics/match-prediction"];
const tabsFor = (program: "frc" | "ftc") => analyticsNav.filter((item) => !isUnavailableInProgram(program, item.href)).map((item) => item.href);
const flat = (nodes: SidebarNode[]): SidebarNode[] => nodes.flatMap((n) => [n, ...(n.children ?? [])]);

describe("the analytics pages are connected and available for both programs", () => {
  it("the two analytics pages and any event key are connected and not greyed out", () => {
    for (const program of ["frc", "ftc"] as const) {
      for (const path of [...PAGES, "/events/2025-USCALAB", "/events/2026lake"]) {
        expect(isUnavailableInProgram(program, path), `${program} ${path}`).toBe(false);
        expect(isPathConnected(program, path), `${program} ${path}`).toBe(true);
      }
    }
  });

  it("the hidden-page list is empty: no page is FRC-only any more (the mechanism stays in code)", () => {
    expect([...FTC_UNAVAILABLE_PATHS]).toEqual([]);
  });
});

describe("tab strip", () => {
  it("lists both pages for both programs, in the same order", () => {
    for (const program of ["frc", "ftc"] as const) for (const page of PAGES) expect(tabsFor(program)).toContain(page);
    const ftc = tabsFor("ftc");
    expect(tabsFor("frc").filter((h) => ftc.includes(h))).toEqual(ftc);
  });

  it("FTC lacks no analytics tab the other program has", () => {
    const missing = tabsFor("frc").filter((h) => !tabsFor("ftc").includes(h));
    expect(missing).toEqual([]);
  });
});

describe("sidebar and customizer resolver", () => {
  it("both programs show the Analytics section (the home of the analytics tabs), with no greyed entry", () => {
    for (const program of ["frc", "ftc"] as const) {
      const out = resolveSidebar({ program, isAdmin: true, can: () => true, config: null });
      const ids = flat([...out.main, ...out.footer]).map((n) => n.id);
      expect(ids).toContain("analytics");
      expect(flat([...out.main, ...out.footer]).some((n) => (n as { greyed?: boolean }).greyed)).toBe(false);
    }
  });
});
