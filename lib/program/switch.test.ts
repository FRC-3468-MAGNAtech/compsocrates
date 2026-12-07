import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ID_PAGE_FALLBACKS, programSwitchHref } from "./switch";

const APP_ROOT = join(process.cwd(), "app", "(app)", "[program]");

/** Every program route that ends in a `[param]` folder, as a pattern ("/judge-book/[cardId]"). */
function idRoutes(dir: string, prefix = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (!statSync(full).isDirectory()) continue;
    const path = `${prefix}/${name}`;
    if (name.startsWith("[")) out.push(path);
    else out.push(...idRoutes(full, path));
  }
  return out;
}

describe("programSwitchHref", () => {
  it("keeps the current page in the other program", () => {
    expect(programSwitchHref("ftc", "/analytics")).toBe("/ftc/analytics");
    expect(programSwitchHref("frc", "/analytics/rankings")).toBe("/frc/analytics/rankings");
    expect(programSwitchHref("ftc", "/admin")).toBe("/ftc/admin");
  });

  it("drops the query and a trailing slash", () => {
    expect(programSwitchHref("ftc", "/my-scouting?game=rebuilt")).toBe("/ftc/my-scouting");
    expect(programSwitchHref("frc", "/scout-accuracy/")).toBe("/frc/scout-accuracy");
  });

  it("goes to the Dashboard from the home path", () => {
    expect(programSwitchHref("ftc", "/")).toBe("/ftc/dashboard");
    expect(programSwitchHref("ftc", "")).toBe("/ftc/dashboard");
  });

  it("leaves a page whose id belongs to one program for its list page", () => {
    expect(programSwitchHref("ftc", "/judge-book/abc123")).toBe("/ftc/judge-book");
    expect(programSwitchHref("frc", "/recap/2026arli")).toBe("/frc/recap");
    expect(programSwitchHref("ftc", "/analytics/teams/3468")).toBe("/ftc/analytics");
    expect(programSwitchHref("ftc", "/events/2026arli")).toBe("/ftc/dashboard");
  });

  it("keeps a person's page (the same account in both programs)", () => {
    expect(programSwitchHref("ftc", "/people/u1")).toBe("/ftc/people/u1");
    expect(programSwitchHref("ftc", "/people/u1/achievements")).toBe("/ftc/people/u1/achievements");
  });

  it("knows every id page of the app", () => {
    expect(idRoutes(APP_ROOT).sort()).toEqual(Object.keys(ID_PAGE_FALLBACKS).sort());
  });
});
