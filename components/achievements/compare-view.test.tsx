import { renderToString as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { compareRows } from "@/lib/achievements/compare";
import { EMPTY_ACHIEVEMENT_CONFIG } from "@/lib/achievements/config";
import { BASE_METRIC_IDS, type AchievementFacts } from "@/lib/achievements/metrics";
import { buildItems } from "@/lib/achievements/view";
import { AchievementsCompareView } from "./compare-view";

const renderToString = (el: React.ReactElement) => render(el).replace(/<!-- -->/g, "");
const build = (facts: AchievementFacts) => buildItems(EMPTY_ACHIEVEMENT_CONFIG, facts, BASE_METRIC_IDS);
const m = (value: number) => ({ all: { value, samples: value }, season: null });

describe("achievements compare view (T-079)", () => {
  const rows = compareRows(build({ "practice-sessions": m(12) }), build({ "practice-sessions": m(3) }));
  const html = renderToString(<AchievementsCompareView name="Sam" rows={rows} />);

  it("says how many each has earned and how many they share", () => {
    expect(html).toContain("Sam has earned 2 of 9. You have earned 1 of 9. You have 1 in common.");
  });

  it("shows their earned state without any progress numbers, and the viewer's own progress", () => {
    expect(html).toContain('data-testid="compare-ten-sessions-theirs"');
    expect(html).toMatch(/compare-ten-sessions-yours[\s\S]*3 \/ 10 sessions/);
    // Their unearned ones show "Not yet" and never a bar or a number of their own.
    const fifty = html.split('data-testid="compare-fifty-sessions"')[1].split("</li>")[0];
    expect(fifty).toContain("Not yet");
    expect(fifty).not.toContain("12 / 50");
    expect(fifty).toContain("3 / 50 sessions");
  });

  it("lists their earned achievements first", () => {
    expect(html.indexOf("compare-first-session")).toBeLessThan(html.indexOf("compare-fifty-sessions"));
  });

  it("draws a plain line when there is nothing to compare", () => {
    expect(renderToString(<AchievementsCompareView name="Sam" rows={[]} />)).toContain("There are no achievements to show.");
  });
});
