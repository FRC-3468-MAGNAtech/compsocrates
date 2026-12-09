import { renderToString as render } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/program/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { recapParts, emptyRecapFacts } from "@/lib/recap/model";
import type { MyRecaps } from "@/lib/recap/use-recap";
import { RecapList } from "./recap-list";
import { RecapStory } from "./recap-story";

const html = (el: React.ReactElement) => render(el).replace(/<!-- -->/g, "");
const parts = recapParts({ ...emptyRecapFacts(), scouting: { entries: 12, teams: 9, matches: 12, perfectEntries: 1, meanAccuracy: 88, bestAccuracy: 100, bestMatch: "Q3" } });

describe("RecapStory (T-093)", () => {
  it("opens on the intro with the event name, a progress bar of intro + parts + outro, and no way back yet", () => {
    const out = html(<RecapStory eventName="Detroit Regional 2026" parts={parts} closeHref="/recap" />);
    expect(out).toContain('data-testid="recap-screen-intro"');
    expect(out).toContain("Detroit Regional 2026");
    expect(out).toContain("One thing to look back on.");
    expect(out).toContain('aria-valuenow="1"');
    expect(out).toContain('aria-valuemax="3"');
    expect(out).toMatch(/data-testid="recap-back"[^>]*disabled|disabled[^>]*data-testid="recap-back"/);
    expect(out).toContain('data-testid="recap-next"');
  });

  it("offers no share control (a recap is private until sharing is designed and built)", () => {
    const out = html(<RecapStory eventName="E" parts={parts} closeHref="/recap" />).toLowerCase();
    expect(out).not.toContain("share");
  });
});

describe("RecapList (T-093)", () => {
  const ready = (over: Partial<Extract<MyRecaps, { status: "ready" }>>): MyRecaps => ({ status: "ready", eligible: true, recaps: [], pending: [], notes: [], games: [], ...over });

  it("links each open game recap to its story and lists the games still running (T-203)", () => {
    const out = html(<RecapList state={ready({ recaps: [{ gameId: "rebuilt", name: "REBUILT", parts, dateEnd: "2026-05-02" }], pending: [{ gameId: "biocore", name: "BIOCORE" }] })} />);
    expect(out).toContain('href="/recap/rebuilt"');
    expect(out).toContain("1 screen");
    expect(out).toContain("season ended 2026-05-02");
    expect(out).toContain("Opens when the season ends: BIOCORE.");
  });

  it("says so when there is none, and when the account has no recap at all (guest or no team)", () => {
    expect(html(<RecapList state={ready({})} />)).toContain('data-testid="recap-empty"');
    expect(html(<RecapList state={ready({ eligible: false })} />)).toContain('data-testid="recap-ineligible"');
  });
});

describe("RecapList has no awards card (owner follow-up to T-203: awards live under the Judge Book)", () => {
  it("does not link to an awards page", () => {
    const out = html(<RecapList state={{ status: "ready", eligible: true, recaps: [], pending: [], notes: [], games: [] }} />);
    expect(out).not.toContain("/awards");
  });
});
