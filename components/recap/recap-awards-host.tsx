"use client";

import { useMemo } from "react";
import { AwardsView } from "@/components/recap/awards-view";
import { GlassPanel } from "@/components/ui/glass-panel";
import { GlassSkeletonGrid } from "@/components/ui/glass-skeleton";
import { useActiveEvents } from "@/lib/active-event";
import { useAuth } from "@/lib/auth";
import { canonicalEventKey } from "@/lib/events/event-key";
import { eventLabel, withEventYear } from "@/lib/events/names";
import { useForms } from "@/lib/forms/forms-context";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { recapGames } from "@/lib/recap/use-recap";
import { saveRecapConfig, useRecapConfig, type RecapConfigState } from "@/lib/recap/use-recap-config";
import { useTeamMembers } from "@/lib/team-members";

/**
 * The team's awards and season settings (T-113; season ends and prescouting games, the owner's follow-up to T-203), read once through `useRecapConfig`. Shown by the Admin Panel's Recap tab (T-204, the editor) and by the
 * Awards page (`/judge-book/awards`). `allowEdit` false shows the list only, even to someone the server lets edit; `editNote` is rendered above the list when
 * the server says this person can edit (the page uses it to point an admin to the Admin Panel).
 */
export function RecapAwardsHost({ allowEdit, editNote }: { allowEdit: boolean; editNote?: React.ReactNode }) {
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
  const forms = useForms();
  const games = useMemo(
    () =>
      recapGames(forms.allSeasons, event.otherGames)
        .sort((a, b) => b.apiSeason - a.apiSeason)
        .map((g) => ({ id: g.id, name: g.name, championshipEnd: event.championshipEnds?.find((c) => c.apiSeason === g.apiSeason)?.date ?? null })),
    [forms.allSeasons, event.otherGames, event.championshipEnds],
  );

  if (!teamId) {
    return (
      <GlassPanel data-testid="awards-no-team" className="py-10 text-center text-sm text-[var(--muted-foreground)]">
        Awards belong to a team. Join a team to see its awards.
      </GlassPanel>
    );
  }
  if (state.status === "loading" || !membersLoaded) return <GlassSkeletonGrid />;
  if (state.status === "error") return <AwardsError state={state} />;
  return (
    <div className="flex flex-col gap-4">
      {state.canEdit && editNote}
      <AwardsView
        config={state.config}
        canEdit={allowEdit && state.canEdit}
        events={events}
        eventName={eventName}
        members={roster}
        games={games}
        judgeAwards={judgeAwards}
        onSave={async (payload) => {
          state.adopt(await saveRecapConfig(program, state.config.version, payload));
        }}
        onReload={state.reload}
      />
    </div>
  );
}

function AwardsError({ state }: { state: Pick<RecapConfigState, "error" | "reload"> }) {
  return (
    <GlassPanel data-testid="awards-error" className="flex flex-col items-center gap-3 py-10 text-center text-sm">
      <p>{state.error ?? "The team's awards could not be read."}</p>
      <button type="button" className="inline-flex min-h-11 items-center rounded-full px-6 text-sm font-medium glass-pill" onClick={state.reload}>
        Try again
      </button>
    </GlassPanel>
  );
}
