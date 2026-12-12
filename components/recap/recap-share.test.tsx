import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RecapShareForm, SHARE_TEXT } from "@/components/recap/recap-share-dialog";
import { SharedRecapBody, SharedWithMeList } from "@/components/recap/shared-recap";
import type { RecapPart } from "@/lib/recap/model";
import { shareLink } from "@/lib/recap/share-client";
import type { TeamMember } from "@/lib/team-members";

// T-199 option 2: the owner's share dialog, the viewer's page and the "Shared with you" list.
const noop = () => {};
const PARTS: RecapPart[] = [
  { id: "event", kind: "event", title: "Your season", headline: "Two events.", stats: [] },
  { id: "scouting", kind: "scouting", title: "Scouting", headline: "40 matches.", stats: [] },
];
const member = (uid: string, name: string): TeamMember => ({ uid, name, email: `${uid}@example.org`, primaryRole: "match-scout", secondaryRoles: [], isAdmin: false, isOwner: false }) as TeamMember;
const MEMBERS = [member("me", "Ada"), member("b", "Bob"), member("c", "Cat")];

const form = (share: Parameters<typeof RecapShareForm>[0]["share"]) =>
  renderToStaticMarkup(
    <RecapShareForm recap={{ gameId: "g", name: "Reefscape", parts: PARTS }} selfUid="me" members={MEMBERS} share={share} busy={false} message={null} origin="https://cs.example" program="ftc" onSave={noop} onNewLink={noop} onStop={noop} />,
  );

describe("RecapShareForm", () => {
  it("lists every part and every teammate except the owner, and offers no stop before anything is shared", () => {
    const html = form(null);
    expect(html).toContain("Your season");
    expect(html).toContain("Scouting");
    expect(html).toContain("Bob");
    expect(html).toContain("Cat");
    expect(html).not.toContain(">Ada<");
    expect(html).not.toContain(SHARE_TEXT.stop);
    expect(html).not.toContain("Share link");
  });

  it("shows the link, a new-link control and stop once a link is on", () => {
    const html = form({ id: "s1", excluded: ["scouting"], sharedWithUids: ["b"], linkEnabled: true, linkToken: "tok", updatedAt: 1 });
    expect(html).toContain("https://cs.example/ftc/recap/shared/s1?t=tok");
    expect(html).toContain(SHARE_TEXT.newLink);
    expect(html).toContain(SHARE_TEXT.stop);
  });
});

describe("shareLink", () => {
  it("builds the program's page with the token", () => {
    expect(shareLink("https://x", "frc", "a b", "t/1")).toBe("https://x/frc/recap/shared/a%20b?t=t%2F1");
  });
});

describe("the viewer's page", () => {
  it("names the owner (a pre-T-025 replacement name reads Former member) and has no share control", () => {
    const html = renderToStaticMarkup(<SharedRecapBody share={{ ownerUid: "o", ownerName: "Deleted Account", gameName: "Reefscape", parts: PARTS, updatedAt: 1 }} />);
    expect(html).toContain("Former member");
    expect(html).toContain("recap-story");
    expect(html).not.toContain(SHARE_TEXT.open);
  });

  it("the Shared with you list shows nothing when empty and one row per share", () => {
    expect(renderToStaticMarkup(<SharedWithMeList shares={[]} status="ready" />)).toBe("");
    const html = renderToStaticMarkup(<SharedWithMeList shares={[{ id: "s1", ownerUid: "o", ownerName: "Ada", gameName: "Reefscape", updatedAt: 1 }]} status="ready" />);
    expect(html).toContain("Shared with you");
    expect(html).toContain("Ada");
    expect(html).toContain("/recap/shared/s1");
  });
});
