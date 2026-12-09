"use client";

import { useParams } from "next/navigation";
import Link from "@/components/program/link";
import { RecapShareButton } from "@/components/recap/recap-share-dialog";
import { RecapStory } from "@/components/recap/recap-story";
import { GlassPanel } from "@/components/ui/glass-panel";
import { GlassSkeletonGrid } from "@/components/ui/glass-skeleton";
import { useAuth } from "@/lib/auth";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { findRecap } from "@/lib/recap/plan";
import { useShareRefresh } from "@/lib/recap/share-client";
import { useMyRecaps } from "@/lib/recap/use-recap";

/** One game's recap as a story (T-093, T-203: one recap per game). Only the signed-in person's own recap is ever computed here; a recap someone shared opens at /recap/shared/{id} as their stored copy (T-199). */
export default function RecapStoryPage() {
  const params = useParams<{ eventKey: string }>();
  const { user, profile } = useAuth();
  const { event } = useProgramConfig();
  const program = useProgram();
  // The story is the one place the team's form entries are read (T-112): the list stays free of that read.
  const state = useMyRecaps(user?.uid ?? null, profile?.teamId || null, { withForms: true });
  const teamId = profile?.teamId || null;
  // T-199: a shared recap gets a fresh copy from here (the story has every part, the list has no form parts), at most every 30 minutes.
  useShareRefresh(program, teamId, state.status === "ready" && state.eligible ? state.recaps : []);
  if (state.status === "loading") return <GlassSkeletonGrid />;
  // T-203: the segment is a game id ("rebuilt"); an older link to an event's recap opens its game's recap. The folder keeps its old name so old links still resolve.
  const recap = state.eligible ? findRecap(state.recaps, decodeURIComponent(params.eventKey), event.keyShape, state.games) : null;
  if (!recap) {
    return (
      <GlassPanel data-testid="recap-unavailable" className="mx-auto flex max-w-xl flex-col items-center gap-3 py-10 text-center">
        <h1 className="text-lg font-semibold">This recap isn&apos;t available</h1>
        <p className="text-sm text-[var(--muted-foreground)]">It opens once the season&apos;s Championship has ended, and only if you took part in that season.</p>
        <Link href="/recap" className="inline-flex min-h-11 items-center rounded-full px-6 text-sm font-medium glass-pill">
          Back to Recap
        </Link>
      </GlassPanel>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {state.notes.length > 0 && (
        <p role="status" data-testid="recap-notes" className="mx-auto max-w-xl text-xs text-[var(--muted-foreground)]">
          {state.notes.join(" ")}
        </p>
      )}
      {teamId && user && (
        <div className="mx-auto flex w-full max-w-xl justify-end">
          <RecapShareButton program={program} teamId={teamId} selfUid={user.uid} recap={recap} />
        </div>
      )}
      <RecapStory eventName={recap.name} parts={recap.parts} closeHref="/recap" />
    </div>
  );
}
