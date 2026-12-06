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
  const ready = (over: Partial<Extract<MyRecaps, { status: "ready" }>>): MyRecaps => ({ status: "ready", eligible: true, recaps: [], pending: [], notes: [], ...over });

  it("links each finished event to its story and lists the ones still running", () => {
    const out = html(<RecapList state={ready({ recaps: [{ eventKey: "2026miket", name: "Detroit Regional 2026", parts, dateEnd: "2026-03-07" }], pending: [{ eventKey: "2026mimid", name: "Midland 2026" }] })} />);
    expect(out).toContain('href="/recap/2026miket"');
    expect(out).toContain("1 screen");
    expect(out).toContain("ended 2026-03-07");
    expect(out).toContain("Opens when the event ends: Midland 2026.");
  });

  it("says so when there is none, and when the account has no recap at all (guest or no team)", () => {
    expect(html(<RecapList state={ready({})} />)).toContain('data-testid="recap-empty"');
    expect(html(<RecapList state={ready({ eligible: false })} />)).toContain('data-testid="recap-ineligible"');
  });
});

describe("RecapList awards link (T-113)", () => {
  it("links to the team's awards page for an eligible person", () => {
    const out = html(<RecapList state={{ status: "ready", eligible: true, recaps: [], pending: [], notes: [] }} />);
    expect(out).toContain('href="/recap/awards"');
  });
});
