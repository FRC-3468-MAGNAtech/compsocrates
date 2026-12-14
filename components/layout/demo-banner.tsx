"use client";

import { useEffect, useState } from "react";
import { MonitorSmartphone } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { demoTimeLeft } from "@/lib/demo/demo-sign-in";
import { cn } from "@/lib/utils";

/** T-393: shown while this tab is signed in through a demo code: the time left and a button that ends the demo here. The provider signs out on time. */
export function DemoBanner({ className }: { className?: string }) {
  const { demoUntil, logout } = useAuth();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (demoUntil === null) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [demoUntil]);
  if (demoUntil === null) return null;
  return (
    <div
      role="status"
      data-testid="demo-banner"
      className={cn("flex flex-wrap items-center gap-2 self-start rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-2.5 text-xs font-medium text-rose-300", className)}
    >
      <MonitorSmartphone className="h-4 w-4 shrink-0" aria-hidden />
      <span>Demo sign-in · {demoTimeLeft(demoUntil, now)}</span>
      <button type="button" onClick={() => void logout()} className="min-h-11 rounded-full px-3 underline underline-offset-2 hover:opacity-80 sm:min-h-0">
        End demo
      </button>
    </div>
  );
}
