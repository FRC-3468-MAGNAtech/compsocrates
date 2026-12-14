"use client";

import { useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { useRouter } from "@/lib/program/navigation";
import { useAuth } from "@/lib/auth";

/**
 * Demo mode (owner, 2026-12-14): the sparkle in the home page tagline. While the owner's demo mode is on (Account Settings > Demo sign-in), a click signs this
 * computer in as the Demo account and opens the Dashboard; while it is off nothing happens. Looks like the plain icon: no hover change, no message.
 * It takes 5 clicks within 3 seconds, so a visitor clicking the icon once or twice never sets it off.
 */
export const DEMO_SPARKLE_CLICKS = 5;
export const DEMO_SPARKLE_WINDOW_MS = 3000;

export function DemoSparkle() {
  const clicks = useRef<number[]>([]);
  const router = useRouter();
  const { signInWithDemoToken } = useAuth();
  const [busy, setBusy] = useState(false);

  // The click's own time stamp (milliseconds since the page loaded) is enough to time the clicks.
  const click = (now: number) => {
    clicks.current = [...clicks.current.filter((t) => now - t < DEMO_SPARKLE_WINDOW_MS), now];
    if (clicks.current.length < DEMO_SPARKLE_CLICKS) return;
    clicks.current = [];
    void open();
  };

  const open = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "sparkle" }) });
      const json = (await res.json().catch(() => ({}))) as { token?: unknown };
      if (res.ok && typeof json.token === "string") {
        await signInWithDemoToken(json.token);
        router.replace("/dashboard");
        return;
      }
    } catch {
      // Off, or unreachable: stays the plain icon.
    }
    setBusy(false);
  };

  return (
    <button type="button" onClick={(e) => click(e.timeStamp)} aria-label="Sparkle" className="-m-1 flex cursor-default items-center p-1" data-testid="demo-sparkle">
      <Sparkles className="h-3.5 w-3.5" style={{ color: "var(--color-secondary)" }} aria-hidden />
    </button>
  );
}
