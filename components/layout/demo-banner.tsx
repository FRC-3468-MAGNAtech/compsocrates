"use client";

import { useEffect, useState } from "react";
import { ArrowRight, MonitorSmartphone } from "lucide-react";
import Link from "@/components/program/link";
import { presentationPosition, presentationStops } from "@/lib/demo/presentation";
import { useProgram } from "@/lib/program/context";
import { usePathname } from "@/lib/program/navigation";
import { useAuth } from "@/lib/auth";
import { demoTimeLeft } from "@/lib/demo/demo-sign-in";
import { cn } from "@/lib/utils";

/**
 * T-393: shown while this tab is signed in through a demo code: the time left and a button that ends the demo here. The provider signs out on time.
 * On a presentation stop (lib/demo/presentation.ts) it also shows the step and a button to the next stop.
 */
export function DemoBanner({ className }: { className?: string }) {
  const { demoUntil, logout } = useAuth();
  const program = useProgram();
  const pathname = usePathname();
  const stops = presentationStops(program);
  const position = presentationPosition(stops, pathname);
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
      {position && (
        <span className="flex items-center gap-2" data-testid="presentation-step">
          <span className="tabular-nums">
            Step {position.index + 1} of {stops.length}
          </span>
          {position.next && (
            <Link
              href={position.next.href}
              data-testid="presentation-next"
              className="flex min-h-11 items-center gap-1.5 rounded-full bg-rose-500/20 px-3 py-1 text-rose-200 transition-colors hover:bg-rose-500/30 sm:min-h-0"
            >
              Next: {position.next.label}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          )}
        </span>
      )}
    </div>
  );
}
