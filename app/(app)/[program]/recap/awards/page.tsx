"use client";

import { useMemo } from "react";
import Link from "@/components/program/link";
import { AwardsView } from "@/components/recap/awards-view";
import { GlassPanel } from "@/components/ui/glass-panel";
import { GlassSkeletonGrid } from "@/components/ui/glass-skeleton";
import { useActiveEvents } from "@/lib/active-event";
import { useAuth } from "@/lib/auth";
import { canonicalEventKey } from "@/lib/events/event-key";
import { eventLabel, withEventYear } from "@/lib/events/names";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { saveRecapConfig, useRecapConfig } from "@/lib/recap/use-recap-config";
import { useTeamMembers } from "@/lib/team-members";

/** The team's awards (T-113): every award with its event and who it is credited to, banquet awards included. A Judge Book editor can also change them and set recap dates. One page for both programs. */
export default function RecapAwardsPage() {
  const { user, profile } = useAuth();
  const teamId = user && profile?.teamId ? profile.teamId : null;
  const program = useProgram();
  const { event, judgeBook } = useProgramConfig();
  const state = useRecapConfig(teamId);
  const { members, loaded: membersLoaded } = useTeamMembers(teamId);
  const { allEvents } = useActiveEvents();

  const events = useMemo(() => {
    const out = new Map<string, string>();
    for (const e of allEvents) {
      const key = canonicalEventKey(event.keyShape, e.code);
      if (key && !out.has(key)) out.set(key, withEventYear(e.name || eventLabel({ key }), key));
    }
    return [...out].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [allEvents, event.keyShape]);
  const eventName = (key: string) => events.find((e) => e.key === key)?.name ?? withEventYear(eventLabel({ key }), key);
  const judgeAwards = useMemo(() => judgeBook.groups.flatMap((g) => g.awards.map((a) => ({ id: a.id, label: `${g.label}: ${a.label}` }))), [judgeBook]);
  const roster = useMemo(() => members.map((m) => ({ uid: m.uid, name: m.name })), [members]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Awards</h1>
        <Link href="/recap" className="inline-flex min-h-11 items-center rounded-full px-5 text-sm font-medium glass-pill">
          Back to Recap
        </Link>
      </div>
      {!teamId ? (
        <GlassPanel data-testid="awards-no-team" className="py-10 text-center text-sm text-[var(--muted-foreground)]">
          Awards belong to a team. Join a team to see its awards.
        </GlassPanel>
      ) : state.status === "loading" || !membersLoaded ? (
        <GlassSkeletonGrid />
      ) : state.status === "error" ? (
        <GlassPanel data-testid="awards-error" className="flex flex-col items-center gap-3 py-10 text-center text-sm">
          <p>{state.error ?? "The team's awards could not be read."}</p>
          <button type="button" className="inline-flex min-h-11 items-center rounded-full px-6 text-sm font-medium glass-pill" onClick={state.reload}>
            Try again
          </button>
        </GlassPanel>
      ) : (
        <AwardsView
          config={state.config}
          canEdit={state.canEdit}
          events={events}
          eventName={eventName}
          members={roster}
          judgeAwards={judgeAwards}
          onSave={async ({ awards, recapDates }) => {
            state.adopt(await saveRecapConfig(program, state.config.version, awards, recapDates));
          }}
          onReload={state.reload}
        />
      )}
    </div>
  );
}
