"use client";

import { useCallback, useEffect, useState } from "react";
import { MonitorSmartphone } from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { authedApi } from "@/lib/api-client";
import { useAuth } from "@/lib/auth";
import { useProgram } from "@/lib/program/context";
import { demoTimeLeft, formatDemoCode, normalizeDemoCode } from "@/lib/demo/demo-sign-in";

type Prepared = { code: string; expiresAt: number };
type Mode = { canUse: boolean; until: number | null };
type Answer = { active?: boolean; demoUntil?: number | null; prepared?: Prepared | null; mode?: Mode | null };

/**
 * T-393: Account Settings > Demo sign-in (team admins). Type the code shown on the demo computer's `/demo` page to sign it in as the team's Demo account
 * (Test Account role: every page but the Admin Panel, its saves kept out of real numbers) for at most an hour; End now stops it at once.
 * Demo mode (owner, 2026-12-14, the platform owner only): while it is on, clicking the sparkle in the home page tagline signs in as the Demo account.
 * Or (owner, 2026-12-14) Prepare a code ahead of time: typed once on the demo computer's `/demo` page, it signs in with no phone step (one use, 36 hours at most).
 */
export function DemoSignInSection() {
  const { profile, demoUntil: ownDemo } = useAuth();
  const program = useProgram();
  const [code, setCode] = useState("");
  const [until, setUntil] = useState<number | null>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const isAdmin = !!profile?.isAdmin && ownDemo === null;

  const call = useCallback(
    async (body: Record<string, unknown>) => {
      setBusy(true);
      setError(null);
      try {
        const res = await authedApi<Answer>("/api/demo/admin", { method: "POST", body: { program, ...body } });
        setUntil(res.active && typeof res.demoUntil === "number" ? res.demoUntil : null);
        if ("prepared" in res) setPrepared(res.prepared ?? null);
        if ("mode" in res) setMode(res.mode ?? null);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : "Something went wrong.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [program]
  );

  // The admin's current demo, if any (answered asynchronously; a failed read just leaves the code form).
  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    authedApi<Answer>("/api/demo/admin", { method: "POST", body: { program, action: "status" } })
      .then((res) => {
        if (cancelled) return;
        setUntil(res.active && typeof res.demoUntil === "number" ? res.demoUntil : null);
        setPrepared(res.prepared ?? null);
        setMode(res.mode ?? null);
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

  if (!isAdmin) return null;
  const typed = normalizeDemoCode(code);

  return (
    <GlassPanel id="demo-sign-in" className="flex flex-col gap-3" data-testid="demo-sign-in-section">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Demo sign-in</h2>
      <p className="text-sm text-[var(--muted-foreground)]">
        Presenting on a computer that isn&apos;t yours? Open <strong>/demo</strong> there and type its code here. It signs in as your team&apos;s Demo account (Test Account: every page but the Admin
        Panel, nothing it saves counts) for up to an hour.
      </p>
      {until !== null ? (
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant="success" data-testid="demo-active">
            Demo on · {demoTimeLeft(until, now)}
          </Badge>
          <Button variant="glass" className="min-h-11" disabled={busy} onClick={() => void call({ action: "end" })}>
            End now
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed) void call({ action: "approve", code: typed }).then((done) => done && setCode(""));
          }}
        >
          <div className="flex flex-col gap-1">
            <Label htmlFor="demo-code">Code on the demo computer</Label>
            <Input id="demo-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABC-DEF" autoComplete="off" autoCapitalize="characters" className="w-40 font-mono uppercase" maxLength={8} />
          </div>
          <Button type="submit" className="min-h-11 gap-2" disabled={busy || !typed}>
            <MonitorSmartphone className="h-4 w-4" aria-hidden />
            Approve
          </Button>
        </form>
      )}
      {mode?.canUse && (
        <div className="flex items-center justify-between gap-4 border-t border-[var(--glass-border)] pt-3" data-testid="demo-mode">
          <div>
            <div className="text-sm font-medium">Demo mode</div>
            <p className="text-xs text-[var(--muted-foreground)]">
              While it&apos;s on, clicking the sparkle next to the tagline on the home page 5 times within 3 seconds signs that computer in as your Demo account, with nothing to type. A second
              click (anyone&apos;s) joins the same demo and never signs you out.{" "}
              {mode.until !== null ? <>Turns off by itself {new Date(mode.until).toLocaleString()}.</> : <>Turns off by itself 36 hours after you turn it on.</>} Turn it off
              when you&apos;re done.
            </p>
          </div>
          <Switch checked={mode.until !== null} disabled={busy} onCheckedChange={(on) => void call({ action: on ? "mode-on" : "mode-off" })} aria-label="Demo mode" />
        </div>
      )}
      <div className="flex flex-col gap-2 border-t border-[var(--glass-border)] pt-3" data-testid="demo-prepared">
        <p className="text-sm text-[var(--muted-foreground)]">
          No phone at hand when you present? Prepare a code now and type it on the demo computer&apos;s <strong>/demo</strong> page (or use the Konami code on the login
          page). It works once, for up to an hour of demo, and expires on its own if it&apos;s never used.
        </p>
        {prepared ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-xl border border-[var(--glass-border)] px-3 py-2 font-mono text-lg tracking-widest" data-testid="demo-prepared-code">
              {formatDemoCode(prepared.code)}
            </span>
            <span className="text-xs text-[var(--muted-foreground)]">Works until {new Date(prepared.expiresAt).toLocaleString()}</span>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void call({ action: "cancel-prepared" })}>
              Cancel code
            </Button>
          </div>
        ) : (
          <Button variant="glass" className="min-h-11 self-start" disabled={busy} onClick={() => void call({ action: "prepare" })} data-testid="demo-prepare">
            Prepare a demo code
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-amber-400">
          {error}
        </p>
      )}
    </GlassPanel>
  );
}
