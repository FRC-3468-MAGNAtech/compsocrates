"use client";

import { useCallback, useMemo, useState } from "react";
import { AchievementsError, AchievementsSkeleton, AchievementsView } from "@/components/achievements/achievements-view";
import { EarnedAchievementNotice } from "@/components/achievements/earned-notice";
import { ProgramPartLoader } from "@/components/achievements/program-parts";
import { PROGRAMS, isPathConnected } from "@/config/programs";
import { PROGRAM_IDS, type ProgramId } from "@/config/programs/types";
import { useAuth } from "@/lib/auth";
import { combineBases, combinedItems, streakNumbersFromBasis, type ProgramAchievementPart } from "@/lib/achievements/combine";
import { buildStreakCards } from "@/lib/achievements/streaks";
import { useMyAchievements, type AchievementPartState } from "@/lib/achievements/use-achievements";
import { usePageAccess } from "@/lib/page-access/store";
import { useProgram } from "@/lib/program/context";

const SCOUT_ACCURACY_PAGE_ID = "scout-accuracy";
const label = (id: ProgramId) => PROGRAMS[id].brand.label;

/**
 * Your achievements, with progress. Open to everyone and needs no team: with none, every achievement shows at zero and the page says what unlocks them.
 * T-380: one page for every program; an achievement both programs have counts your work in both (the owner's choice, 2026-12-13).
 * T-392: merged completely, with no All / program filter (the owner, 2026-12-14: tabs overcomplicate it): every program's achievements load at once and show as one set.
 * Only an achievement that belongs to some programs and not others (a team's custom one) is tagged. Best Scout ranks inside one team and game, so it stays with its program.
 */
export default function AchievementsPage() {
  const { user, profile } = useAuth();
  const current = useProgram();
  const state = useMyAchievements(user?.uid ?? null, profile?.teamId || null);
  // T-227: "Recommend a scout" lives on Scout Accuracy; it stays here only for a recommender who cannot open that page (a Lead Strategist by default).
  const pageAccess = usePageAccess();

  // The programs on the page: the ones whose Achievements page is connected, in program order.
  const programs = useMemo(() => PROGRAM_IDS.filter((id) => PROGRAMS[id].pagesConnected && isPathConnected(id, "/achievements")), []);
  const others = useMemo(() => programs.filter((id) => id !== current), [programs, current]);
  const [otherParts, setOtherParts] = useState<Partial<Record<ProgramId, AchievementPartState>>>({});
  const [now] = useState(() => new Date());
  const onPart = useCallback((id: ProgramId, part: AchievementPartState) => setOtherParts((prev) => (prev[id] === part ? prev : { ...prev, [id]: part })), []);

  const loadedOthers = useMemo(
    () => others.flatMap((id) => {
      const part = otherParts[id];
      return part?.status === "ready" ? [{ id, part }] : [];
    }),
    [others, otherParts],
  );

  const combined = useMemo(() => {
    if (state.status !== "ready") return null;
    const parts: ProgramAchievementPart[] = [
      { program: current, config: state.config, metrics: PROGRAMS[current].achievementMetrics, basis: state.basis },
      ...loadedOthers.map(({ id, part }) => ({ program: id, config: part.config, metrics: PROGRAMS[id].achievementMetrics, basis: part.basis })),
    ];
    const all = combinedItems(parts, programs.map((id) => ({ program: id, metrics: PROGRAMS[id].achievementMetrics })), now);
    const streaks = loadedOthers.length > 0 ? buildStreakCards(streakNumbersFromBasis(combineBases(parts.map((p) => p.basis)), now)) : state.streaks;
    return { all, streaks, noTeam: state.noTeam && loadedOthers.every((o) => o.part.noTeam) };
  }, [state, current, loadedOthers, programs, now]);
  // T-322: the popup for achievements earned since this browser last looked (the combined ids are the popup's keys).
  // Only once every program has answered, so work still loading never looks like a new achievement.
  const allAnswered = others.every((id) => otherParts[id] && otherParts[id]?.status !== "loading");
  const earned = useMemo(() => (combined && allAnswered ? combined.all.filter((i) => i.progress.earned).map((i) => ({ key: i.id, name: i.def.name })) : null), [combined, allAnswered]);

  const view = useMemo(() => {
    if (!combined) return null;
    const shown = combined.all.map((i) => ({ ...i, tag: programs.length > 1 && i.programs.length < programs.length ? i.programs.map(label).join(" + ") : undefined }));
    return { shown, streaks: combined.streaks, noTeam: combined.noTeam };
  }, [combined, programs]);

  const otherNotes = others.flatMap((id) => {
      const part = otherParts[id];
      if (!part || part.status === "loading") return [{ id, text: `Loading your ${label(id)} achievements…`, testid: "loading" }];
      if (part.status === "error") return [{ id, text: `Your ${label(id)} achievements couldn't be loaded. ${part.message}`, testid: "error" }];
      if (part.settingsError) return [{ id, text: `Your ${label(id)} team's custom achievements couldn't be loaded, so only the built-in ones are shown.`, testid: "settings-error" }];
      if (part.noTeam) return [{ id, text: `You have no ${label(id)} team yet, so no ${label(id)} work is counted.`, testid: "no-team" }];
      return [];
    });

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-semibold tracking-tight">Achievements</h1>
      <EarnedAchievementNotice uid={user?.uid ?? null} earned={earned} onAchievementsPage />
      {others.map((id) => (
        <ProgramPartLoader key={id} program={id} onChange={onPart} />
      ))}
      {state.status === "loading" && <AchievementsSkeleton />}
      {state.status === "error" && <AchievementsError message={state.message} />}
      {state.status === "ready" && view && (
        <>
          {state.settingsError && (
            <p role="status" className="text-xs text-[var(--muted-foreground)]" data-testid="achievements-settings-error">
              Your team&apos;s custom achievements couldn&apos;t be loaded, so only the built-in ones are shown.
            </p>
          )}
          <AchievementsView
            items={view.shown}
            noTeam={view.noTeam}
            streaks={view.streaks}
            showcase={state.showcase}
            recommend={!pageAccess.can(SCOUT_ACCURACY_PAGE_ID) ? state.recommend : null}
            titles={state.titles}
            notice={<ProgramNotices notes={otherNotes} />}
          />
        </>
      )}
    </div>
  );
}

function ProgramNotices({ notes }: { notes: { id: string; text: string; testid: string }[] }) {
  if (notes.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 text-xs text-[var(--muted-foreground)]" role="status" data-testid="achievements-program-notices">
      {notes.map((n) => (
        <p key={`${n.id}-${n.testid}`} data-testid={`achievements-program-${n.testid}`}>
          {n.text}
        </p>
      ))}
    </div>
  );
}

