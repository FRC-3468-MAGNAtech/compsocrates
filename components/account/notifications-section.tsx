"use client";

import { useState, useSyncExternalStore } from "react";
import { Bell } from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AddToHomeScreenHint } from "@/components/ui/add-to-home-screen-hint";
import { useAuth } from "@/lib/auth";
import { useProgramData } from "@/lib/program/data";
import { requestAndRegisterPush, type PushRegistrationResult } from "@/lib/notifications";

/** What the browser allows for this site: "unsupported" when it has no notifications at all (and on the server). */
export type BrowserPermission = "default" | "granted" | "denied" | "unsupported";
export type EnableState = "idle" | "requesting" | "enabled" | Extract<PushRegistrationResult, { ok: false }>["reason"];

const subscribe = () => () => {};
const readPermission = (): BrowserPermission => (typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported");

const FAILURE: Record<string, string> = {
  unsupported: "This browser can't receive notifications.",
  denied: "Notifications are blocked for this site. Allow them in the browser's site settings, then try again.",
  "not-configured": "Notifications aren't set up on this server yet.",
  error: "Couldn't turn on notifications on this device. Check your connection and try again.",
};

/** The section's content, pure (props only) so it can be rendered in a test. */
export function NotificationsBody({ permission, state, onEnable }: { permission: BrowserPermission; state: EnableState; onEnable: () => void }) {
  const blocked = permission === "denied" && state !== "enabled";
  return (
    <>
      <p className="text-sm text-[var(--muted-foreground)]">
        Get a notification on this device when a teammate asks for a sub-in, and when your Live practice match has been scored. Turn it on once on each device you use.
      </p>
      {state === "enabled" ? (
        <Badge variant="success" className="self-start" data-testid="notifications-on">
          On for this device
        </Badge>
      ) : permission === "unsupported" ? (
        <p className="text-sm text-[var(--muted-foreground)]">{FAILURE.unsupported}</p>
      ) : (
        <Button variant="glass" className="min-h-11 gap-2 self-start" disabled={state === "requesting" || blocked} onClick={onEnable} data-testid="notifications-enable">
          <Bell className="h-4 w-4" aria-hidden />
          {state === "requesting" ? "Turning on…" : permission === "granted" ? "Check this device is registered" : "Turn on notifications"}
        </Button>
      )}
      {blocked && <p className="text-xs text-amber-400">{FAILURE.denied}</p>}
      {state !== "idle" && state !== "requesting" && state !== "enabled" && !blocked && (
        <p role="alert" className="text-xs text-amber-400">
          {FAILURE[state]}
        </p>
      )}
      <AddToHomeScreenHint />
    </>
  );
}

/** Account Settings > Notifications (T-371 follow-up): turn on push for this device without going through Live practice. Saves the device token on this program's user doc. */
export function NotificationsSection() {
  const { user } = useAuth();
  const data = useProgramData();
  const permission = useSyncExternalStore(subscribe, readPermission, () => "unsupported" as const);
  const [state, setState] = useState<EnableState>("idle");
  if (!user) return null;
  const enable = async () => {
    setState("requesting");
    const result = await requestAndRegisterPush(user.uid, data);
    setState(result.ok ? "enabled" : result.reason);
  };
  return (
    <GlassPanel id="notifications" className="flex flex-col gap-3" data-testid="notifications-section">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Notifications</h2>
      <NotificationsBody permission={permission} state={state} onEnable={() => void enable()} />
    </GlassPanel>
  );
}
