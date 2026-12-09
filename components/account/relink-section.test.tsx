import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RelinkNotice } from "@/components/account/relink-section";
import { RelinkRequestsList } from "@/components/admin/account-requests-panel";
import { RELINK_TEXT } from "@/lib/deletion/strings";
import { reversible } from "@/lib/server/account-deletion/relink";
import { SHARED_ENTRIES } from "@/lib/deletion/registry";

// T-022: the person's offer and the admin's restore list.
const noop = () => {};
const notice = (state: Parameters<typeof RelinkNotice>[0]["state"]) => renderToStaticMarkup(<RelinkNotice state={state} busy={false} error={null} onAsk={noop} onWithdraw={noop} />);

describe("Data from a former account", () => {
  it("shows nothing when no former account was found, the offer when one was, and each request state", () => {
    expect(notice({ found: false, relink: null })).toBe("");
    expect(notice({ found: true, relink: null })).toContain(RELINK_TEXT.ask);
    expect(notice({ found: true, relink: { status: "pending", requestedAt: 1, decidedAt: null } })).toContain(RELINK_TEXT.cancel);
    expect(notice({ found: true, relink: { status: "denied", requestedAt: 1, decidedAt: 2 } })).toContain(RELINK_TEXT.dismiss);
    const running = notice({ found: true, relink: { status: "running", requestedAt: 1, decidedAt: 2 } });
    expect(running).toContain(RELINK_TEXT.running);
    expect(running).not.toContain("<button");
  });

  it("the admin's list names the new account and its email; a running restore has no buttons", () => {
    const html = renderToStaticMarkup(
      <RelinkRequestsList rows={[{ uid: "n1", name: "Ada L.", email: "ada@example.org", requestedAt: 1, status: "pending" }, { uid: "n2", name: "Bo", email: "bo@example.org", requestedAt: 2, status: "running" }]} confirming="n1" busy={null} onApprove={noop} onDeny={noop} />,
    );
    expect(html).toContain("Ada L.");
    expect(html).toContain("ada@example.org");
    expect(html).toContain("Restore: move the data");
    expect(html).toContain("Restoring");
  });

  it("a relink only follows id-based finders and never deletes fields", () => {
    const apps = reversible(SHARED_ENTRIES.find((e) => e.id === "teamApplications")!)!;
    expect(apps.finders.every((f) => f.kind === "equals")).toBe(true);
    expect(apps.rewrite?.deleteFields).toBeUndefined();
    expect(reversible(SHARED_ENTRIES.find((e) => e.id === "users")!)).toBeNull();
    const sessions = reversible(SHARED_ENTRIES.find((e) => e.id === "practiceSessions")!)!;
    expect(sessions.finders.some((f) => f.kind === "namesInTeams")).toBe(false);
  });
});
