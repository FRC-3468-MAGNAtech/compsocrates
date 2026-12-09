"use client";

import { RecapList } from "@/components/recap/recap-list";
import { SharedWithMeSection } from "@/components/recap/shared-recap";
import { useAuth } from "@/lib/auth";
import { useMyRecaps } from "@/lib/recap/use-recap";

/** Your event recaps (T-093): private to you, one story per finished event. One page for both programs; the program only supplies the data. */
export default function RecapPage() {
  const { user, profile } = useAuth();
  const state = useMyRecaps(user?.uid ?? null, profile?.teamId || null);
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">Recap</h1>
      <RecapList state={state} />
      <SharedWithMeSection teamId={profile?.teamId || null} />
    </div>
  );
}
