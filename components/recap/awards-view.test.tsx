import { renderToString as render } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/program/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

import { EMPTY_RECAP_CONFIG, type RecapConfig } from "@/lib/recap/awards";
import { AwardsView, type AwardsViewProps } from "./awards-view";

const html = (el: React.ReactElement) => render(el).replace(/<!-- -->/g, "");
const config: RecapConfig = {
  ...EMPTY_RECAP_CONFIG,
  version: 3,
  awards: [
    { id: "a1", title: "Judges' Award", eventKey: "2026miket", judgeAwardId: null, people: ["u1", "gone"] },
    { id: "a2", title: "Season Banquet Award", eventKey: null, judgeAwardId: null, people: ["u2"] },
    { id: "a3", title: "Impact", eventKey: "2026miket", judgeAwardId: "impact", people: [] },
  ],
  seasons: { rebuilt: { end: "2026-05-10", prescout: ["reefscape"] } },
};
const props = (over: Partial<AwardsViewProps> = {}): AwardsViewProps => ({
  config,
  canEdit: false,
  events: [{ key: "2026miket", name: "Detroit Regional 2026" }],
  eventName: (k) => (k === "2026miket" ? "Detroit Regional 2026" : k),
  members: [{ uid: "u1", name: "Ada Lovelace" }, { uid: "u2", name: "Grace Hopper" }],
  games: [{ id: "rebuilt", name: "REBUILT", championshipEnd: "2026-05-02" }, { id: "reefscape", name: "REEFSCAPE", championshipEnd: "2025-04-19" }],
  judgeAwards: [{ id: "impact", label: "Awards: Impact" }],
  onSave: async () => {},
  onReload: () => {},
  ...over,
});

describe("AwardsView (T-113)", () => {
  it("lists every award with its event, banquet awards included, and names people (never an id)", () => {
    const out = html(<AwardsView {...props()} />);
    expect(out).toContain("Judges&#x27; Award");
    expect(out).toContain("Detroit Regional 2026");
    expect(out).toContain("Banquet (no event)");
    expect(out).toContain("Ada Lovelace, Former member");
    expect(out).toContain("Grace Hopper");
    expect(out).toContain("Credited from the Judge Book cards filed under Awards: Impact.");
    expect(out).not.toContain("gone");
    expect(out).not.toContain('data-testid="awards-editor"');
  });

  it("shows an empty state, with a prompt for editors only", () => {
    expect(html(<AwardsView {...props({ config: EMPTY_RECAP_CONFIG })} />)).toContain("No awards recorded yet.");
    expect(html(<AwardsView {...props({ config: EMPTY_RECAP_CONFIG })} />)).not.toContain("Add the first one");
    expect(html(<AwardsView {...props({ config: EMPTY_RECAP_CONFIG, canEdit: true })} />)).toContain("Add the first one below.");
  });

  it("gives an editor the editor with the awards, the Judge Book tie only on an award with an event, and one season row per game with its end day and prescouting games", () => {
    const out = html(<AwardsView {...props({ canEdit: true })} />);
    expect(out).toContain('data-testid="awards-editor"');
    expect(out).toContain('data-testid="award-edit-a1"');
    expect(out).toContain('data-testid="award-edit-a2"');
    // a2 is a banquet award: it has no Judge Book select, the other two do.
    const section = (id: string) => out.split(`data-testid="award-edit-${id}"`)[1].split("data-testid=\"award-edit-")[0].split(">Seasons<")[0];
    expect(section("a2")).not.toContain("Judge Book award");
    expect(section("a1")).toContain("Judge Book award");
    expect(out).toContain('value="2026-05-10"');
    const season = (id: string) => out.split(`data-testid="season-${id}"`)[1].split('data-testid="season-')[0];
    expect(season("rebuilt")).toContain("The team&#x27;s date replaces the Championship date.");
    expect(season("rebuilt")).toMatch(/aria-pressed="true"[^>]*>REEFSCAPE/);
    expect(season("reefscape")).toContain("Championship ends 2025-04-19.");
    expect(season("reefscape")).toMatch(/aria-pressed="false"[^>]*>REBUILT/);
    expect(out).toContain('data-testid="awards-save"');
  });
});
