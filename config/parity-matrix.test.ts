import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PARITY_MATRIX } from "@/config/parity-matrix";
import { programDifferences } from "@/config/parity-diff";
import { FRC_PROGRAM } from "@/config/programs/frc";
import { FTC_PROGRAM } from "@/config/programs/ftc";
import type { ProgramConfig } from "@/config/programs/types";
import { analyticsNav, NAV_PAGES } from "@/lib/nav";

/**
 * Guard (T-007 step 1): the two programs may differ only where the difference is recorded with a reason in `config/parity-matrix.ts`. The differences are computed from
 * the two REAL config objects, not from a table, so a new program-specific value, a new hidden page or a dropped Admin tab fails here until it is recorded. A recorded
 * row whose difference is gone fails too, so the list of planned work shrinks as the sweep completes. This is a config-level test (no browser, no Firebase): it cannot see
 * a page that exists in both programs but behaves differently; that stays the manual side-by-side check (vault note "Parity Rule"). It builds on, and does not replace,
 * `config/parity-guard.test.ts` (code patterns).
 */

const PAGE_PATHS = [...NAV_PAGES.map((page) => page.href), ...analyticsNav.map((tab) => tab.href)];
const differences = programDifferences(FRC_PROGRAM, FTC_PROGRAM, PAGE_PATHS);
const recorded = new Map(PARITY_MATRIX.map((row) => [row.key, row]));

describe("parity matrix: every difference between FRC and FTC has a recorded reason", () => {
  it("no difference is unrecorded (record it in config/parity-matrix.ts, or make the programs the same)", () => {
    const unrecorded = differences.filter((diff) => !recorded.has(diff.key)).map((diff) => `${diff.key}: FRC ${diff.frc.slice(0, 60)} | FTC ${diff.ftc.slice(0, 60)}`);
    expect(unrecorded).toEqual([]);
  });

  it("no recorded row is stale (its difference is gone: delete the row)", () => {
    const live = new Set(differences.map((diff) => diff.key));
    expect(PARITY_MATRIX.filter((row) => !live.has(row.key)).map((row) => row.key)).toEqual([]);
  });

  it("the table is well formed: one row per key, a real reason, and a T-007 task on every planned row", () => {
    expect(new Set(PARITY_MATRIX.map((row) => row.key)).size).toBe(PARITY_MATRIX.length);
    for (const row of PARITY_MATRIX) {
      expect(row.reason.trim().length, row.key).toBeGreaterThanOrEqual(20);
      if (row.kind === "planned") expect(row.task, row.key).toMatch(/^T-007:[a-z-]+$/);
    }
  });

  it("prints the open differences as the sweep's checklist", () => {
    const open = PARITY_MATRIX.filter((row) => row.kind === "planned");
    const byTask = new Map<string, string[]>();
    for (const row of open) byTask.set(row.task, [...(byTask.get(row.task) ?? []), row.key]);
    const lines = [...byTask].map(([task, keys]) => `  ${task}: ${keys.join(", ")}`);
    console.info(`[parity-matrix] ${differences.length} differences: ${PARITY_MATRIX.length - open.length} deliberate, ${open.length} planned (T-007 checklist)\n${lines.join("\n")}`);
    expect(open.length).toBeGreaterThanOrEqual(0);
  });
});

describe("parity matrix: pages a program lacks are hidden, never greyed out or gated", () => {
  it("every page connected in one program only is listed in the other's unavailablePaths", () => {
    const gated = differences.filter((diff) => diff.key.startsWith("path:")).map((diff) => diff.key.slice("path:".length));
    const hiddenInFtc = new Set<string>(FTC_PROGRAM.unavailablePaths);
    expect(gated.filter((path) => !hiddenInFtc.has(path))).toEqual([]);
  });

  it("a hidden page is not also listed as connected, and names a real page", () => {
    const connected = FTC_PROGRAM.connection.paths === "all" ? [] : FTC_PROGRAM.connection.paths;
    for (const path of FTC_PROGRAM.unavailablePaths) {
      expect(connected, path).not.toContain(path);
      expect(PAGE_PATHS, `${path} is not a page of the app`).toContain(path);
    }
    expect(FRC_PROGRAM.unavailablePaths).toEqual([]);
  });

  it("every connected FTC path is a route the app has (a stale path would silently connect nothing)", () => {
    const connected = FTC_PROGRAM.connection.paths === "all" ? [] : FTC_PROGRAM.connection.paths;
    const root = path.resolve(__dirname, "..", "app", "(app)", "[program]");
    expect(connected.filter((route) => !existsSync(path.join(root, ...route.split("/").filter(Boolean))))).toEqual([]);
  });
});

describe("parity matrix: the difference finder itself", () => {
  const twin = (over: Partial<ProgramConfig>): ProgramConfig => ({ ...FRC_PROGRAM, id: "ftc", ...over });

  it("two programs with the same config differ nowhere", () => {
    expect(programDifferences(FRC_PROGRAM, twin({}), PAGE_PATHS)).toEqual([]);
  });

  it("finds a changed value, a flipped feature, a hidden page and a dropped Admin tab", () => {
    const other = twin({
      event: { ...FRC_PROGRAM.event, allianceSize: 2 },
      connection: { paths: PAGE_PATHS, features: { ...FRC_PROGRAM.connection.features, subIns: false } },
      unavailablePaths: ["/judge-book"],
      admin: { ...FRC_PROGRAM.admin, tabs: FRC_PROGRAM.admin.tabs.filter((tab) => tab !== "recovery") },
    });
    expect(programDifferences(FRC_PROGRAM, other, PAGE_PATHS).map((diff) => diff.key).sort()).toEqual(["admin.tab:recovery", "connection.features.subIns", "event.allianceSize", "path:/judge-book"]);
  });

  it("compares each grouped part as one key, not field by field", () => {
    const other = twin({ membership: { ...FRC_PROGRAM.membership, defaultJoinRole: "someone-else" } });
    expect(programDifferences(FRC_PROGRAM, other, PAGE_PATHS).map((diff) => diff.key)).toEqual(["membership"]);
  });

  it("refuses to compare a program with itself", () => {
    expect(() => programDifferences(FRC_PROGRAM, FRC_PROGRAM, PAGE_PATHS)).toThrow();
  });
});
