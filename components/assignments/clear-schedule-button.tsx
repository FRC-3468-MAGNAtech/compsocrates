"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

/**
 * T-285 (owner, 2026-12-11): clear a published schedule, after a confirmation. Cleared, not deleted: Undo brings back this one version (in this tab for FRC, which keeps
 * no stored history), and anything older is gone.
 */
export function ClearScheduleButton({ what, onConfirm }: { what: string; onConfirm: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't clear the schedule. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant="ghost" size="sm" className="gap-1.5" onClick={() => setOpen(true)} data-testid="clear-schedule">
        <Trash2 className="h-3.5 w-3.5" /> Clear schedule
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Clear the published {what}?</DialogTitle>
          <DialogDescription>
            Nobody will be assigned for this event until a new schedule is published. Right after clearing, Undo brings this schedule back; an older version can&apos;t be
            restored.
          </DialogDescription>
          {error && (
            <p role="alert" className="mt-2 text-xs text-amber-400">
              {error}
            </p>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => void confirm()}>
              {busy ? "Clearing…" : "Clear schedule"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
