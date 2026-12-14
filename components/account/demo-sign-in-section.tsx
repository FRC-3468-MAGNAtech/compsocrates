"use client";

import { useCallback, useEffect, useState } from "react";
import { MonitorSmartphone } from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { authedApi } from "@/lib/api-client";
import { useAuth } from "@/lib/auth";
import { useProgram } from "@/lib/program/context";
import { demoTimeLeft, normalizeDemoCode } from "@/lib/demo/demo-sign-in";

type Answer = { active?: boolean; demoUntil?: number | null };

/**
 * T-393: Account Settings > Demo sign-in (team admins). Type the code shown on the demo computer's `/demo` page to sign it in as the team's Demo account
 * (Test Account role: every page but the Admin Panel, its saves kept out of real numbers) for at most an hour; End now stops it at once.
 */
export function DemoSignInSection() {
  const { profile, demoUntil: ownDemo } = useAuth();
  const program = useProgram();
  const [code, setCode] = useState("");
  const [until, setUntil] = useState<number | null>(null);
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
        if (!cancelled) setUntil(res.active && typeof res.demoUntil === "number" ? res.demoUntil : null);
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
      {error && (
        <p role="alert" className="text-xs text-amber-400">
          {error}
        </p>
      )}
    </GlassPanel>
  );
}
