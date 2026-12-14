"use client";

import { useState } from "react";
import { History, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import type { PracticeDraft } from "@/lib/practice-draft";

// T-323: the unfinished robot kept on this device. Resume continues it at that robot and video time; Discard forgets it.

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export function DraftBanner({ draft, onResume, onDiscard }: { draft: PracticeDraft; onResume: () => Promise<void> | void; onDiscard: () => Promise<void> | void }) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void> | void) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const saved = new Date(draft.savedAt);
  return (
    <GlassPanel strong className="flex flex-wrap items-center justify-between gap-3 border-amber-400/30" data-testid="practice-draft-banner">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15">
          <History className="h-5 w-5 text-amber-300" aria-hidden />
        </span>
        <div>
          <div className="text-sm font-semibold">Unfinished match on this device</div>
          <div className="text-xs text-[var(--muted-foreground)]">
            Robot {draft.robotIndex + 1} of {draft.robotCount} (#{draft.teamNumber}), video at {clock(draft.videoTime)}
            {Number.isNaN(saved.getTime()) ? "" : `, saved ${saved.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`}
          </div>
        </div>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => run(onResume)} disabled={busy}>
          Resume
        </Button>
        <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => run(onDiscard)} disabled={busy}>
          <Trash2 className="h-3.5 w-3.5" /> Discard
        </Button>
      </div>
    </GlassPanel>
  );
}
