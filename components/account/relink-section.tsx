"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { ApiError } from "@/lib/api-client";
import { deletionApi, useAccountDeletionEnabled, type MyRelink } from "@/lib/deletion/client";
import { DELETION_TEXT, RELINK_TEXT as T, friendlyDeletionError } from "@/lib/deletion/strings";

const errorText = (err: unknown) => (err instanceof ApiError ? friendlyDeletionError(err.code, err.message) : DELETION_TEXT.generic);

/** The words and buttons for a relink state, drawn from props so a test can render each. Nothing renders when no former account was found. */
export function RelinkNotice(props: { state: MyRelink; busy: boolean; error: string | null; onAsk: () => void; onWithdraw: () => void }) {
  const r = props.state.relink;
  if (!r && !props.state.found) return null;
  const text = !r ? T.found : r.status === "pending" ? T.pending : r.status === "denied" ? T.denied : T.running;
  return (
    <GlassPanel className="flex flex-col gap-3" data-testid="relink-section">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">{T.title}</h2>
      <p role="status" className="text-sm">
        {text}
      </p>
      {props.error && (
        <p role="alert" className="text-sm text-red-400">
          {props.error}
        </p>
      )}
      {!r ? (
        <Button type="button" variant="outline" className="min-h-11 self-start" onClick={props.onAsk} disabled={props.busy}>
          {props.busy ? T.asking : T.ask}
        </Button>
      ) : r.status === "pending" || r.status === "denied" ? (
        <Button type="button" variant="ghost" className="min-h-11 self-start" onClick={props.onWithdraw} disabled={props.busy}>
          {r.status === "pending" ? T.cancel : T.dismiss}
        </Button>
      ) : null}
    </GlassPanel>
  );
}

/**
 * Account Settings > Data from a former account (T-022). One server call when the page opens (only while the deletion switch is ON): the server looks up the
 * account's VERIFIED email among deleted accounts' kept emails and answers yes or no. The person decides; nothing is restored until a team admin approves.
 */
export function RelinkSection() {
  const enabled = useAccountDeletionEnabled();
  const [state, setState] = useState<MyRelink | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    deletionApi
      .myRelink()
      .then((s) => alive && setState(s))
      .catch(() => alive && setState(null));
    return () => {
      alive = false;
    };
  }, [enabled]);

  if (!enabled || !state) return null;

  const act = (work: () => Promise<MyRelink>) => {
    setBusy(true);
    setError(null);
    work()
      .then(setState)
      .catch((err) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };

  return (
    <RelinkNotice
      state={state}
      busy={busy}
      error={error}
      onAsk={() =>
        act(async () => {
          await deletionApi.requestRelink();
          return { found: true, relink: { status: "pending", requestedAt: Date.now(), decidedAt: null } };
        })
      }
      onWithdraw={() =>
        act(async () => {
          await deletionApi.cancelRelink();
          return deletionApi.myRelink();
        })
      }
    />
  );
}
