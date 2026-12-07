import { renderToString as render } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/program/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { EMPTY_ACHIEVEMENT_CONFIG } from "@/lib/achievements/config";
import { BASE_METRIC_IDS } from "@/lib/achievements/metrics";
import type { RecommendTools } from "@/lib/achievements/use-achievements";
import { buildItems } from "@/lib/achievements/view";
import { AchievementsView, BestScoutTitles } from "./achievements-view";
import { RecommendPanel } from "./recommend-panel";

const html = (el: React.ReactElement) => render(el).replace(/<!-- -->/g, "");
const items = buildItems(EMPTY_ACHIEVEMENT_CONFIG, {}, BASE_METRIC_IDS);
const tools = (over: Partial<RecommendTools> = {}): RecommendTools => ({
  choices: [
    { uid: "s1", name: "Scout One" },
    { uid: "s2", name: "Scout Two" },
  ],
  selected: ["s2"],
  limit: 3,
  save: async () => {},
  ...over,
});

describe("RecommendPanel (T-046)", () => {
  it("T-209: starts collapsed, showing only its heading and how many are picked", () => {
    const out = html(<RecommendPanel tools={tools()} />);
    expect(out).toContain('data-testid="achievements-recommend"');
    expect(out).toMatch(/aria-expanded="false"[^>]*data-testid="recommend-toggle"|data-testid="recommend-toggle"[^>]*aria-expanded="false"/);
    expect(out).toContain("1 of 3 picked");
    expect(out).not.toContain('data-testid="recommend-choices"');
    expect(out).not.toContain('data-testid="recommend-save"');
  });
  it("lists the scouts a mentor may pick, with their current picks checked and the limit stated", () => {
    const out = html(<RecommendPanel tools={tools()} defaultOpen />);
    expect(out).toContain('data-testid="achievements-recommend"');
    expect(out).toContain("Scout One");
    expect(out).toContain("Scout Two");
    expect(out).toContain('data-testid="recommend-s2"');
    expect(out).toMatch(/data-state="checked"[^>]*data-testid="recommend-s2"|data-testid="recommend-s2"[^>]*data-state="checked"/);
    expect(out).toMatch(/data-state="unchecked"[^>]*data-testid="recommend-s1"|data-testid="recommend-s1"[^>]*data-state="unchecked"/);
    expect(out).toContain("1 of 3 picked.");
    expect(out).toContain("up to 3 scouts");
    expect(out).toContain("Nobody sees who recommended them.");
  });
  it("saving is off until something changes", () => {
    const out = html(<RecommendPanel tools={tools()} defaultOpen />);
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*data-testid="recommend-save"|<button[^>]*data-testid="recommend-save"[^>]*disabled=""/);
  });
  it("says so when nobody is eligible to be recommended", () => {
    const out = html(<RecommendPanel tools={tools({ choices: [], selected: [] })} defaultOpen />);
    expect(out).toContain('data-testid="recommend-empty"');
    expect(out).not.toContain('data-testid="recommend-choices"');
  });
});

describe("the Achievements page with Best Scout extras (T-046)", () => {
  it("shows the recommend panel only when the person may recommend", () => {
    expect(html(<AchievementsView items={items} noTeam={false} recommend={null} />)).not.toContain("achievements-recommend");
    expect(html(<AchievementsView items={items} noTeam={false} />)).not.toContain("achievements-recommend");
    expect(html(<AchievementsView items={items} noTeam={false} recommend={tools()} />)).toContain("achievements-recommend");
  });
  it("shows a title for each game the person was recorded as Best Scout, and nothing when there are none", () => {
    const out = html(<AchievementsView items={items} noTeam={false} titles={["BIOBUZZ", "REBUILT"]} />);
    expect(out).toContain('data-testid="achievements-titles"');
    expect(out).toContain("Best Scout: BIOBUZZ");
    expect(out).toContain("Best Scout: REBUILT");
    expect(html(<AchievementsView items={items} noTeam={false} titles={[]} />)).not.toContain("achievements-titles");
    expect(html(<BestScoutTitles titles={["X"]} />)).toContain("Best Scout: X");
  });
});
