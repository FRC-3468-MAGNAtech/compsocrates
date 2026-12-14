import { renderToString as render } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/program/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { EMPTY_ACHIEVEMENT_CONFIG } from "@/lib/achievements/config";
import { BASE_METRIC_IDS, type AchievementFacts } from "@/lib/achievements/metrics";
import { buildItems } from "@/lib/achievements/view";
import { Progress } from "@/components/ui/progress";
import { buildStreakCards } from "@/lib/achievements/streaks";
import { AchievementsCompact, AchievementsView } from "./achievements-view";

const facts: AchievementFacts = { "practice-sessions": { all: { value: 3, samples: 3 }, season: null }, "longest-streak": { all: { value: 4, samples: 3 }, season: null } };
const renderToString = (el: React.ReactElement) => render(el).replace(/<!-- -->/g, "");
const items = buildItems(EMPTY_ACHIEVEMENT_CONFIG, facts, BASE_METRIC_IDS);

describe("Progress", () => {
  it("is an accessible progressbar with its values and a label", () => {
    const html = renderToString(<Progress value={3} max={5} label="Practice Pro" />);
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="3"');
    expect(html).toContain('aria-valuemin="0"');
    expect(html).toContain('aria-valuemax="5"');
    expect(html).toContain('aria-label="Practice Pro"');
  });
  it("caps the value at the maximum", () => {
    expect(renderToString(<Progress value={9} max={5} label="x" />)).toContain('aria-valuenow="5"');
  });
});

describe("Achievements page body", () => {
  it("shows every achievement with a progress bar, grouped, and the earned count", () => {
    const html = renderToString(<AchievementsView items={items} noTeam={false} />);
    expect(html).toContain("1 of 9 earned");
    expect(html).toContain('data-testid="achievement-first-session"');
    expect((html.match(/role="progressbar"/g) ?? []).length).toBe(9);
    expect(html).toContain("Practice");
    expect(html).toContain("Accuracy");
  });
  it("a no-team account sees the explanation and every achievement at zero", () => {
    const empty = buildItems(EMPTY_ACHIEVEMENT_CONFIG, {}, BASE_METRIC_IDS);
    const html = renderToString(<AchievementsView items={empty} noTeam />);
    expect(html).toContain('data-testid="achievements-no-team"');
    expect(html).toContain("0 of 9 earned");
  });
});

describe("profile section", () => {
  it("the owner sees the count, the closest next one with its bar, and See all", () => {
    const html = renderToString(<AchievementsCompact items={items} isSelf />);
    expect(html).toContain("1 of 9");
    expect(html).toContain("Next up: 5-Day Streak");
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('href="/achievements"');
  });
  it("another viewer sees only the earned ones: no bars, no unearned names, no counts of the rest", () => {
    const html = renderToString(<AchievementsCompact items={items} isSelf={false} />);
    expect(html).toContain("First Session");
    expect(html).not.toContain("10 Sessions");
    expect(html).not.toContain("5-Day Streak");
    expect(html).not.toContain('role="progressbar"');
    expect(html).not.toContain("See all");
    expect(html).not.toMatch(/\d+ of \d+/);
  });
  it("another viewer sees only the best tier of a measure and a View all link to that person's list (T-079)", () => {
    const many = buildItems(EMPTY_ACHIEVEMENT_CONFIG, { "practice-sessions": { all: { value: 12, samples: 12 }, season: null } }, BASE_METRIC_IDS);
    const html = renderToString(<AchievementsCompact items={many} isSelf={false} personUid="u 1" />);
    expect(html).toContain("10 Sessions");
    expect(html).not.toContain("First Session");
    expect(html).toContain('href="/people/u%201/achievements"');
    expect(html).toContain("View all");
    expect(renderToString(<AchievementsCompact items={many} isSelf personUid="u 1" />)).not.toContain("View all");
  });
  it("another viewer of someone with none earned sees a plain line", () => {
    const html = renderToString(<AchievementsCompact items={buildItems(EMPTY_ACHIEVEMENT_CONFIG, {}, BASE_METRIC_IDS)} isSelf={false} />);
    expect(html).toContain("No achievements earned yet");
  });
});

describe("streaks on the page (T-047)", () => {
  const streaks = buildStreakCards({ practice: { current: 3, longest: 6 }, perfectTrial: { current: 0, longest: 0 } });
  it("shows both streaks with the current run, the best run and what is left", () => {
    const html = renderToString(<AchievementsView items={items} noTeam={false} streaks={streaks} />);
    expect(html).toContain('data-testid="achievements-streaks"');
    expect(html).toContain("Practice streak");
    expect(html).toContain("100% Trial streak");
    expect(html).toContain("2 more days in a row for 5-Day Streak");
    expect(html).toContain("Best: 6 days");
    expect(html).toContain("5 days in a row earns King of the Hill.");
    expect(html).toContain('aria-valuenow="3"');
  });
  it("without streaks the page has no streaks section", () => {
    expect(renderToString(<AchievementsView items={items} noTeam={false} />)).not.toContain("achievements-streaks");
  });
});

describe("Best Scout standing (T-046)", () => {
  it("shows an eligible scout their own rank, and nothing about anyone else", () => {
    const html = renderToString(<AchievementsView items={items} noTeam={false} showcase={{ status: "ranked", rank: 2, of: 5, score: 61.2 }} />);
    expect(html).toContain('data-testid="achievements-showcase"');
    expect(html).toContain("Best Scout: you are ranked 2 of 5");
    expect(html).not.toContain("61.2");
  });
  it("tells a scout who has too few sessions how many are left", () => {
    const html = renderToString(<AchievementsView items={items} noTeam={false} showcase={{ status: "needs-sessions", sessions: 1, needed: 3 }} />);
    expect(html).toContain("not ranked yet");
    expect(html).toContain("Complete 2 more practice sessions");
    expect(renderToString(<AchievementsView items={items} noTeam={false} showcase={{ status: "needs-sessions", sessions: 2, needed: 3 }} />)).toContain("Complete 1 more practice session ");
  });
  it("tells a person who is not eligible that they are not eligible (T-211), with no rank or count", () => {
    const html = renderToString(<AchievementsView items={items} noTeam={false} showcase={{ status: "not-eligible" }} />);
    expect(html).toContain('data-testid="achievements-showcase"');
    expect(html).toContain('data-testid="showcase-not-eligible"');
    expect(html).toContain("Best Scout: not eligible");
    expect(html).not.toContain("you are ranked");
    expect(html).not.toContain("more practice");
  });
  it("shows nothing when there is no standing", () => {
    expect(renderToString(<AchievementsView items={items} noTeam={false} showcase={null} />)).not.toContain("achievements-showcase");
    expect(renderToString(<AchievementsView items={items} noTeam={false} />)).not.toContain("achievements-showcase");
  });
});

describe("T-380: one page for every program", () => {
  it("draws the program filter, the notice and each card's program tag", async () => {
    const { ProgramAchievementsFilter } = await import("./program-parts");
    const tagged = items.map((i) => ({ ...i, tag: "FRC + FTC" }));
    const html = renderToString(
      <AchievementsView
        items={tagged}
        noTeam={false}
        programFilter={<ProgramAchievementsFilter programs={["frc", "ftc"]} value="frc" onChange={() => {}} label={(id) => id.toUpperCase()} />}
        notice={<p data-testid="notice">Loading</p>}
      />,
    );
    expect(html).toContain('data-testid="achievements-program-filter"');
    expect(html).toContain(">All<");
    expect(html).toContain(">FTC<");
    expect(html).toContain('data-testid="notice"');
    expect(html).toContain('data-testid="achievement-programs-first-session"');
    expect(html).toContain("FRC + FTC");
  });
  it("one program alone draws no tag", () => {
    expect(renderToString(<AchievementsView items={items} noTeam={false} />)).not.toContain("achievement-programs-");
  });
});
