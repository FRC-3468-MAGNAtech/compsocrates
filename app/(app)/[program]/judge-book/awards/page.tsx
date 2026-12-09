"use client";

import Link from "@/components/program/link";
import { RecapAwardsHost } from "@/components/recap/recap-awards-host";
import { GlassPanel } from "@/components/ui/glass-panel";
import { usePermissions } from "@/lib/permissions";

/**
 * The team's awards (T-113): every award with its event and who it is credited to, banquet awards included. One page for both programs.
 * T-204: an admin edits them in the Admin Panel's Recap tab (this page points there); a Judge Book editor who is not an admin cannot open the
 * Admin Panel, so they still edit here. Owner follow-up (2026-12-08): awards are not part of Recap, so the page lives under the Judge Book (it was `/recap/awards`).
 */
export default function RecapAwardsPage() {
  const { isAdmin } = usePermissions();
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Awards</h1>
        <Link href="/judge-book" className="inline-flex min-h-11 items-center rounded-full px-5 text-sm font-medium glass-pill">
          Back to Judge Book
        </Link>
      </div>
      <RecapAwardsHost
        allowEdit={!isAdmin}
        editNote={
          isAdmin ? (
            <GlassPanel data-testid="awards-admin-note" className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <span className="text-[var(--muted-foreground)]">Awards and season ends are edited in the Admin Panel.</span>
              <Link href="/admin?tab=recap" className="inline-flex min-h-11 items-center rounded-full px-5 text-sm font-medium glass-pill">
                Open Admin Panel &gt; Recap
              </Link>
            </GlassPanel>
          ) : undefined
        }
      />
    </div>
  );
}
