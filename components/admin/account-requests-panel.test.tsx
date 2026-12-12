import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AccountRequestsList, deletableMembers } from "@/components/admin/account-requests-panel";
import { PROGRAMS } from "@/config/programs";
import { resolveAdminTabs } from "@/lib/admin/tabs";
import type { TeamMember } from "@/lib/team-members";

// T-025: Admin Panel > Account requests.
const member = (uid: string, name: string, over: Partial<TeamMember> = {}): TeamMember => ({ uid, name, email: "", primaryRole: "match-scout", secondaryRoles: [], isAdmin: false, isOwner: false, ...over });
const OPAQUE = "deleted-0123456789abcdef0123456789abcdef";
const noop = () => {};

describe("the Account requests tab", () => {
  it("is shown to team admins in both programs only while the deletion switch is ON", () => {
    for (const program of ["frc", "ftc"] as const) {
      const admin = PROGRAMS[program].admin;
      expect(resolveAdminTabs(admin, { isPlatformOwner: false, canManageForms: true })).not.toContain("account-requests");
      expect(resolveAdminTabs(admin, { isPlatformOwner: false, canManageForms: true, accountDeletionEnabled: true })).toContain("account-requests");
      // A teamless platform owner sees platform tabs only: this one reads team data.
      expect(resolveAdminTabs(admin, { isPlatformOwner: true, canManageForms: true, accountDeletionEnabled: true, teamless: true })).not.toContain("account-requests");
    }
  });

  it("offers only members who are not the admin, an admin or the owner, by name", () => {
    const rows = deletableMembers([member("me", "Me"), member("a", "Zed"), member("b", "Ann", { isAdmin: true }), member("c", "Cy", { isOwner: true }), member("d", "Bo")], "me");
    expect(rows.map((m) => m.name)).toEqual(["Bo", "Zed"]);
  });

  it("names each request from the roster, never by uid, and asks twice before approving", () => {
    const rows = [
      { uid: "u1", requestedAt: 1_700_000_000_000 },
      { uid: OPAQUE, requestedAt: 0 },
    ];
    const html = renderToStaticMarkup(<AccountRequestsList rows={rows} members={[member("u1", "Ada")]} confirming={null} busy={null} onApprove={noop} onDeny={noop} />);
    expect(html).toContain("Ada");
    expect(html).toContain("Former member");
    expect(html).not.toContain("u1<");
    expect(html).not.toContain(OPAQUE);
    expect(html).toContain("Approve");
    const confirming = renderToStaticMarkup(<AccountRequestsList rows={rows} members={[member("u1", "Ada")]} confirming="u1" busy={null} onApprove={noop} onDeny={noop} />);
    expect(confirming).toContain("Approve: delete this account");
    expect(renderToStaticMarkup(<AccountRequestsList rows={[]} members={[]} confirming={null} busy={null} onApprove={noop} onDeny={noop} />)).toContain("No requests are waiting.");
  });
});
