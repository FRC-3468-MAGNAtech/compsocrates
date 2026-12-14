"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { MonitorSmartphone, RefreshCw } from "lucide-react";
import { useRouter } from "@/lib/program/navigation";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { cardEntranceVariants } from "@/lib/motion";
import { BRAND } from "@/config/brand";
import { DEMO_POLL_MS, DEMO_PREPARED_CODE_LENGTH, formatDemoCode, normalizeDemoCode } from "@/lib/demo/demo-sign-in";

type Phase =
  | { kind: "loading" }
  | { kind: "waiting"; requestId: string; secret: string; code: string; expiresAt: number }
  | { kind: "signing-in" }
  | { kind: "expired" }
  | { kind: "error"; message: string };

async function postDemo(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await fetch("/api/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : "Couldn't reach the server.");
  return json;
}

/**
 * T-393: demo sign-in for a computer that is not yours. This page shows a short code; a team admin types it in Account Settings > Demo sign-in on their
 * own phone, and this tab is signed in as the team's Demo account for at most an hour. No password is typed here. Reached directly at `/demo`, or by
 * typing the Konami code on the login page. Or (owner, 2026-12-14) type a code an admin prepared ahead of time: signed in at once, no phone step.
 */
export default function DemoSignInPage() {
  const router = useRouter();
  const { user, profile, loading, signInWithDemoToken, firebaseReady } = useAuth();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [prepared, setPrepared] = useState("");
  const [redeeming, setRedeeming] = useState(false);
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const preparedCode = normalizeDemoCode(prepared, DEMO_PREPARED_CODE_LENGTH);

  const redeem = async () => {
    if (!preparedCode) return;
    setRedeeming(true);
    setRedeemError(null);
    try {
      const res = await postDemo({ action: "redeem", code: preparedCode });
      if (typeof res.token !== "string") throw new Error("That demo code isn't valid.");
      setPhase({ kind: "signing-in" });
      await signInWithDemoToken(res.token);
      router.replace("/dashboard");
    } catch (err) {
      setRedeemError(err instanceof Error ? err.message : "That demo code isn't valid.");
      setRedeeming(false);
    }
  };

  const requestCode = useCallback(async () => {
    setPhase({ kind: "loading" });
    try {
      const res = await postDemo({ action: "request" });
      setPhase({ kind: "waiting", requestId: String(res.requestId), secret: String(res.secret), code: String(res.code), expiresAt: Number(res.expiresAt) });
    } catch (err) {
      setPhase({ kind: "error", message: err instanceof Error ? err.message : "Couldn't get a demo code." });
    }
  }, []);

  // Someone already signed in here goes straight in.
  useEffect(() => {
    if (loading || !user || phase.kind === "signing-in") return;
    router.replace(profile?.teamId ? "/dashboard" : "/apply-to-team");
  }, [loading, user, profile, router, phase.kind]);

  useEffect(() => {
    if (loading || user) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void requestCode();
    // Ask once per visit; "Get a new code" asks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // Ask the server every few seconds whether an admin approved this code.
  useEffect(() => {
    if (phase.kind !== "waiting") return;
    let stopped = false;
    const timer = setInterval(async () => {
      if (Date.now() >= phase.expiresAt) {
        setPhase({ kind: "expired" });
        return;
      }
      try {
        const res = await postDemo({ action: "poll", requestId: phase.requestId, secret: phase.secret });
        if (stopped) return;
        if (res.state === "ready" && typeof res.token === "string") {
          stopped = true;
          setPhase({ kind: "signing-in" });
          await signInWithDemoToken(res.token);
          router.replace("/dashboard");
        } else if (res.state === "expired" || res.state === "used") {
          setPhase({ kind: "expired" });
        }
      } catch {
        // A dropped poll is retried on the next tick.
      }
    }, DEMO_POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [phase, signInWithDemoToken, router]);

  return (
    <div className="flex min-h-[70vh] items-center justify-center py-16">
      <motion.div variants={cardEntranceVariants} initial="hidden" animate="show" className="w-full max-w-md">
        <GlassPanel strong className="flex flex-col items-center gap-5 text-center" data-testid="demo-sign-in">
          <MonitorSmartphone className="h-8 w-8 text-[var(--muted-foreground)]" aria-hidden />
          <div>
            <h1 className="text-2xl font-semibold">Demo sign-in</h1>
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">Sign this computer in to {BRAND.name} without a password, for up to an hour.</p>
          </div>

          {!firebaseReady && <p className="rounded-lg bg-amber-500/15 px-3 py-2 text-xs text-amber-300">Sign-in isn&apos;t configured on this server.</p>}

          {phase.kind !== "signing-in" && (
            <form
              className="flex w-full flex-col items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void redeem();
              }}
              data-testid="demo-redeem"
            >
              <Label htmlFor="demo-prepared-code">Have a demo code from Account Settings?</Label>
              <div className="flex w-full flex-wrap justify-center gap-2">
                <Input
                  id="demo-prepared-code"
                  value={prepared}
                  onChange={(e) => setPrepared(e.target.value)}
                  placeholder="ABCD-EFGH"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  autoFocus
                  maxLength={10}
                  className="w-44 text-center font-mono uppercase tracking-widest"
                />
                <Button type="submit" className="min-h-11" disabled={redeeming || !preparedCode}>
                  {redeeming ? "Signing in…" : "Sign in"}
                </Button>
              </div>
              {redeemError && (
                <p role="alert" className="text-xs text-amber-400">
                  {redeemError}
                </p>
              )}
              <p className="mt-2 text-xs text-[var(--muted-foreground)]">Or have a team admin approve the code below from their phone.</p>
            </form>
          )}

          {phase.kind === "loading" && <p className="text-sm text-[var(--muted-foreground)]">Getting a code…</p>}

          {phase.kind === "waiting" && (
            <>
              <p className="font-mono text-5xl font-semibold tracking-[0.2em]" data-testid="demo-code" aria-label={`Demo code ${phase.code.split("").join(" ")}`}>
                {formatDemoCode(phase.code)}
              </p>
              <p className="text-sm text-[var(--muted-foreground)]">
                On a team admin&apos;s phone, open <strong>Account Settings &gt; Demo sign-in</strong> and type this code. This page signs in by itself once it is approved.
              </p>
              <p className="text-xs text-[var(--muted-foreground)]">The code works for 10 minutes. Closing this browser signs the demo out.</p>
            </>
          )}

          {phase.kind === "signing-in" && <p className="text-sm">Signing in…</p>}

          {(phase.kind === "expired" || phase.kind === "error") && (
            <>
              <p role="alert" className="text-sm text-amber-400">
                {phase.kind === "error" ? phase.message : "This code has expired."}
              </p>
              <Button variant="glass" className="min-h-11 gap-2" onClick={() => void requestCode()}>
                <RefreshCw className="h-4 w-4" aria-hidden />
                Get a new code
              </Button>
            </>
          )}
        </GlassPanel>
      </motion.div>
    </div>
  );
}
