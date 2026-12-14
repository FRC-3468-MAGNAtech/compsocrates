"use client";

import { useCallback, useEffect, useState } from "react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { authedApi } from "@/lib/api-client";
import { useAuth } from "@/lib/auth";
import { useProgram } from "@/lib/program/context";
import { demoTimeLeft } from "@/lib/demo/demo-sign-in";

type Mode = { canUse: boolean; until: number | null };
type Answer = { active?: boolean; demoUntil?: number | null; mode?: Mode | null };

/**
 * T-393: Account Settings > Demo sign-in. Demo mode (owner, 2026-12-14, the platform owner only): while it is on, 5 quick clicks on the sparkle in the home page
 * tagline sign that computer in as the Demo account (Test Account role: its saves kept out of real numbers) for at most an hour. A running demo shows here with
 * End now (team admins). The typed codes this section used to take were removed once demo mode replaced them.
 */
export function DemoSignInSection() {
  const { profile, demoUntil: ownDemo } = useAuth();
  const program = useProgram();
  const [until, setUntil] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const isAdmin = !!profile?.isAdmin && ownDemo === null;

  const apply = (res: Answer) => {
    setUntil(res.active && typeof res.demoUntil === "number" ? res.demoUntil : null);
    if ("mode" in res) setMode(res.mode ?? null);
  };

  const call = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true);
      setError(null);
      try {
        apply(await authedApi<Answer>("/api/demo/admin", { method: "POST", body: { program, ...body } }));
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong.");
      } finally {
        setBusy(false);
      }
    },
    [program]
  );

  // The current demo and the demo mode switch (answered asynchronously; a failed read leaves the section empty).
  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    authedApi<Answer>("/api/demo/admin", { method: "POST", body: { program, action: "status" } })
      .then((res) => {
        if (!cancelled) apply(res);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isAdmin, program]);

  useEffect(() => {
    if (until === null) return;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= until) setUntil(null);
    }, 30_000);
    return () => clearInterval(timer);
  }, [until]);

  // Only the platform owner can turn demo mode on; another admin sees the section only while a demo of theirs is running.
  if (!isAdmin || (!mode?.canUse && until === null)) return null;

  return (
    <GlassPanel id="demo-sign-in" className="flex flex-col gap-3" data-testid="demo-sign-in-section">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Demo sign-in</h2>
      {mode?.canUse && (
        <div className="flex items-center justify-between gap-4" data-testid="demo-mode">
          <div>
            <div className="text-sm font-medium">Demo mode</div>
            <p className="text-xs text-[var(--muted-foreground)]">
              While it&apos;s on, clicking the sparkle next to the tagline on the home page 5 times within 3 seconds signs that computer in as your Demo account (Test
              Account: nothing it saves counts) for up to an hour, with nothing to type. Another click, anyone&apos;s, joins the same demo and never signs you out.{" "}
              {mode.until !== null ? <>Turns off by itself {new Date(mode.until).toLocaleString()}.</> : <>Turns off by itself 36 hours after you turn it on.</>} Turn it off
              when you&apos;re done.
            </p>
          </div>
          <Switch checked={mode.until !== null} disabled={busy} onCheckedChange={(on) => void call({ action: on ? "mode-on" : "mode-off" })} aria-label="Demo mode" />
        </div>
      )}
      {until !== null && (
        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--glass-border)] pt-3">
          <Badge variant="success" data-testid="demo-active">
            Demo on · {demoTimeLeft(until, now)}
          </Badge>
          <Button variant="glass" className="min-h-11" disabled={busy} onClick={() => void call({ action: "end" })}>
            End now
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-amber-400">
          {error}
        </p>
      )}
    </GlassPanel>
  );
}
