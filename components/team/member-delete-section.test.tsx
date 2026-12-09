import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { canOfferMemberDelete, MemberDeleteSection } from "@/components/team/member-delete-section";
import { ACCOUNT_REQUESTS_TEXT as T } from "@/lib/deletion/strings";

// T-025: "Delete member" in Team Management's member editor (the same server action as Admin Panel > Account requests).
const member = (over: Partial<{ uid: string; isAdmin: boolean; isOwner: boolean }> = {}) => ({ uid: "u2", isAdmin: false, isOwner: false, ...over });
const on = { selfUid: "me", isAdmin: true, deletionOn: true };

describe("canOfferMemberDelete", () => {
  it("offers it to an admin for a plain member while the deletion switch is ON", () => {
    expect(canOfferMemberDelete(member(), on)).toBe(true);
  });

  it("never offers it with the switch OFF, to a non-admin, for oneself, another admin or the owner", () => {
    expect(canOfferMemberDelete(member(), { ...on, deletionOn: false })).toBe(false);
    expect(canOfferMemberDelete(member(), { ...on, isAdmin: false })).toBe(false);
    expect(canOfferMemberDelete(member({ uid: "me" }), on)).toBe(false);
    expect(canOfferMemberDelete(member({ isAdmin: true }), on)).toBe(false);
    expect(canOfferMemberDelete(member({ isOwner: true }), on)).toBe(false);
    expect(canOfferMemberDelete(member(), { ...on, selfUid: null })).toBe(false);
  });
});

describe("MemberDeleteSection", () => {
  it("asks for the typed word and starts with the button off", () => {
    const html = renderToStaticMarkup(<MemberDeleteSection onDelete={async () => "started"} />);
    expect(html).toContain(T.deleteTitle);
    expect(html).toContain(T.deleteConfirm);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/);
  });
});
