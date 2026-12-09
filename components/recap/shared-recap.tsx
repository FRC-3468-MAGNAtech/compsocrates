"use client";

import { useEffect, useState } from "react";
import { Share2 } from "lucide-react";
import Link from "@/components/program/link";
import { RecapStory } from "@/components/recap/recap-story";
import { GlassPanel } from "@/components/ui/glass-panel";
import { GlassSkeletonGrid } from "@/components/ui/glass-skeleton";
import { ApiError } from "@/lib/api-client";
import { useAuth } from "@/lib/auth";
import { shownPersonName } from "@/lib/people/display-name";
import { useProgram } from "@/lib/program/context";
import { recapShareApi, useSharedWithMe, type SharedRecap, type SharedWithMe } from "@/lib/recap/share-client";

const when = (ms: number) => (ms > 0 ? new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");

/** The viewer's page: the owner's copy as a story, with whose it is and when it was last updated. No share button (a viewer cannot reshare). */
export function SharedRecapBody({ share }: { share: SharedRecap }) {
  const owner = shownPersonName(share.ownerName) || "A teammate";
  return (
    <div className="flex flex-col gap-3">
      <p data-testid="shared-recap-owner" className="mx-auto max-w-xl text-center text-sm text-[var(--muted-foreground)]">
        {owner}&apos;s recap, shared with you. Updated {when(share.updatedAt)}.
      </p>
      <RecapStory eventName={share.gameName} parts={share.parts} closeHref="/recap" />
    </div>
  );
}

export function SharedRecapView({ id, token }: { id: string; token: string | null }) {
  const program = useProgram();
  const { user } = useAuth();
  const [state, setState] = useState<{ status: "loading" } | { status: "ready"; share: SharedRecap } | { status: "error"; message: string }>({ status: "loading" });
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    recapShareApi
      .view(program, id, token)
      .then((share) => !cancelled && setState({ status: "ready", share }))
      .catch((err: unknown) => !cancelled && setState({ status: "error", message: err instanceof ApiError ? err.message : "Couldn't open this recap." }));
    return () => {
      cancelled = true;
    };
  }, [program, id, token, user]);
  if (state.status === "loading") return <GlassSkeletonGrid />;
  if (state.status === "error") {
    return (
      <GlassPanel data-testid="shared-recap-unavailable" className="mx-auto flex max-w-xl flex-col items-center gap-3 py-10 text-center">
        <h1 className="text-lg font-semibold">This recap isn&apos;t available</h1>
        <p className="text-sm text-[var(--muted-foreground)]">{state.message}</p>
        <Link href="/recap" className="inline-flex min-h-11 items-center rounded-full px-6 text-sm font-medium glass-pill">
          Back to Recap
        </Link>
      </GlassPanel>
    );
  }
  return <SharedRecapBody share={state.share} />;
}

/** "Shared with you" on the Recap page, as plain props. Nothing shows when nothing is shared. */
export function SharedWithMeList({ shares, status }: { shares: readonly SharedWithMe[]; status: "loading" | "ready" | "error" }) {
  if (status === "error") return <p className="text-xs text-[var(--muted-foreground)]">Couldn&apos;t load the recaps shared with you.</p>;
  if (shares.length === 0) return null;
  return (
    <section aria-labelledby="shared-with-me" className="flex flex-col gap-3" data-testid="shared-with-me">
      <h2 id="shared-with-me" className="text-lg font-semibold">
        Shared with you
      </h2>
      <ul className="flex flex-col gap-2">
        {shares.map((s) => (
          <li key={s.id}>
            <Link href={`/recap/shared/${encodeURIComponent(s.id)}`} className="glass-card flex min-h-11 items-center gap-3 p-4 text-sm">
              <Share2 className="h-4 w-4 shrink-0" aria-hidden />
              <span className="flex-1">
                <span className="font-medium">{shownPersonName(s.ownerName) || "A teammate"}</span> · {s.gameName}
              </span>
              <span className="text-xs text-[var(--muted-foreground)]">{when(s.updatedAt)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SharedWithMeSection({ teamId }: { teamId: string | null }) {
  const program = useProgram();
  const state = useSharedWithMe(program, teamId);
  return <SharedWithMeList shares={state.shares} status={state.status} />;
}
