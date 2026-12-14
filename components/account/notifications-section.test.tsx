import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NotificationsBody, type BrowserPermission, type EnableState } from "@/components/account/notifications-section";

const html = (permission: BrowserPermission, state: EnableState = "idle") => renderToStaticMarkup(<NotificationsBody permission={permission} state={state} onEnable={() => {}} />);
const enableDisabled = (h: string) => (h.match(/<button[^>]*data-testid="notifications-enable"[^>]*>/)?.[0] ?? "").includes(' disabled=""');

describe("T-371 Account Settings > Notifications", () => {
  it("offers to turn notifications on and says what they are for", () => {
    const h = html("default");
    expect(h).toContain("Turn on notifications");
    expect(h).toContain("asks for a sub-in");
    expect(enableDisabled(h)).toBe(false);
  });
  it("once allowed, offers to re-register this device; after success says it is on", () => {
    expect(html("granted")).toContain("Check this device is registered");
    expect(html("granted", "enabled")).toContain("On for this device");
  });
  it("explains a blocked site and an unsupported browser instead of a dead button", () => {
    const blocked = html("denied");
    expect(blocked).toContain("blocked for this site");
    expect(enableDisabled(blocked)).toBe(true);
    expect(html("unsupported")).toContain("can&#x27;t receive notifications");
    expect(html("unsupported")).not.toContain("notifications-enable");
  });
  it("says why it failed", () => {
    expect(html("default", "error")).toContain("Couldn&#x27;t turn on notifications");
    expect(html("default", "not-configured")).toContain("aren&#x27;t set up");
  });
});
