"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle, Award, Flame, Trophy } from "lucide-react";
import Link from "@/components/program/link";
import { AchievementCard } from "@/components/achievements/achievement-card";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { GlassSkeletonGrid } from "@/components/ui/glass-skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { AchievementIcon } from "@/components/achievements/achievement-icon";
import { dayWord, type StreakCard } from "@/lib/achievements/streaks";
import { RecommendPanel } from "@/components/achievements/recommend-panel";
import type { ShowcaseStanding } from "@/lib/achievements/showcase";
import { useBestScoutSeason, type RecommendTools } from "@/lib/achievements/use-achievements";
import { bestScoutSeasonNote } from "@/lib/achievements/showcase-season";
import { bestEarned } from "@/lib/achievements/compare";
import { earnedOnly, filterAndSort, groupByCategory, summarize, type AchievementFilter, type AchievementItem } from "@/lib/achievements/view";
import { progressText } from "@/components/achievements/achievement-card";

const FILTERS: { id: AchievementFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "earned", label: "Earned" },
  { id: "in-progress", label: "In progress" },
];

/**
 * The Achievements page body, as plain props (the connected page fetches; the browser-test fixture can render this). Grouped by category, a filter, "Next up"
 * order (the closest unearned first). `noTeam` adds the note that explains what unlocks them.
 */
export function AchievementsView({
  items,
  noTeam,
  streaks,
  showcase,
  recommend,
  titles,
  programFilter,
  notice,
}: {
  /** T-380: `tag` names the programs an achievement belongs to (their short labels joined) on the page for every program. */
  items: (AchievementItem & { tag?: string })[];
  noTeam: boolean;
  streaks?: StreakCard[];
  showcase?: ShowcaseStanding | null;
  /** T-046: shown only to a person who may recommend and cannot open Scout Accuracy, where the panel lives (T-227). */
  recommend?: RecommendTools | null;
  /** T-046: the games this person was recorded as Best Scout. */
  titles?: string[];
  /** T-380: the program filter (All / one program), drawn above everything else. */
  programFilter?: ReactNode;
  /** T-380: a line under the filter (another program still loading, or what counts on a shared achievement). */
  notice?: ReactNode;
}) {
  const [filter, setFilter] = useState<AchievementFilter>("all");
  const shown = filterAndSort(items, filter);
  const { earned, total } = summarize(items);
  const groups = groupByCategory(shown);

  return (
    <div className="flex flex-col gap-5" data-testid="achievements-view">
      {programFilter}
      {notice}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--muted-foreground)]" data-testid="achievements-count" aria-live="polite">
          {earned} of {total} earned
        </p>
        <Tabs value={filter} onValueChange={(v) => setFilter(v as AchievementFilter)}>
          <TabsList aria-label="Filter achievements">
            {FILTERS.map((f) => (
              <TabsTrigger key={f.id} value={f.id} className="min-h-11 px-4">
                {f.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      {titles && titles.length > 0 && <BestScoutTitles titles={titles} />}

      {showcase && <ShowcasePanel standing={showcase} />}

      {recommend && <RecommendPanel tools={recommend} />}

      {streaks && streaks.length > 0 && <StreaksPanel streaks={streaks} />}

      {noTeam && (
        <GlassPanel data-testid="achievements-no-team" className="flex items-start gap-3 text-sm">
          <Award className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-primary)]" aria-hidden />
          <p className="text-[var(--muted-foreground)]">
            Achievements are earned by practicing and scouting with a team: practice sessions, accuracy, streaks, events attended and matches scouted. Join a team and your progress shows up here.
          </p>
        </GlassPanel>
      )}

      {shown.length === 0 && (
        <GlassPanel data-testid="achievements-empty" className="py-10 text-center text-sm text-[var(--muted-foreground)]">
          {filter === "earned" ? "Nothing earned yet. Pick one from In progress and get started." : filter === "in-progress" ? "Everything here is earned." : "There are no achievements to show."}
        </GlassPanel>
      )}

      {groups.map((g) => (
        <section key={g.category} aria-label={g.category} className="flex flex-col gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">{g.category}</h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {g.items.map((i) => (
              <AchievementCard key={i.id} def={i.def} progress={i.progress} earned={i.progress.earned} tag={i.tag} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/**
 * T-046: the signed-in scout's own Best Scout standing, this season only (T-234). It says where THEY stand (rank among the ranked scouts) or what is still needed to be ranked,
 * and nothing about anyone else. T-211: a person the team's settings leave out is told so (like "not ranked yet"), instead of seeing nothing.
 */
export function ShowcasePanel({ standing, title = "Showcase" }: { standing: ShowcaseStanding; title?: string }) {
  const seasonNote = bestScoutSeasonNote(useBestScoutSeason());
  return (
    <section aria-label="Best Scout" className="flex flex-col gap-3" data-testid="achievements-showcase">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">{title}</h2>
      <GlassPanel className="flex items-start gap-3 text-sm">
        <Trophy className="mt-0.5 h-5 w-5 shrink-0 text-[var(--color-primary)]" aria-hidden />
        {standing.status === "ranked" ? (
          <div className="flex flex-col gap-0.5" data-testid="showcase-ranked">
            <span className="font-medium">
              Best Scout: you are ranked {standing.rank} of {standing.of}
            </span>
            <span className="text-xs text-[var(--muted-foreground)]">{seasonNote} Ranked from practice accuracy, sessions completed, and real-event accuracy and matches scouted.</span>
          </div>
        ) : standing.status === "not-eligible" ? (
          <div className="flex flex-col gap-0.5" data-testid="showcase-not-eligible">
            <span className="font-medium">Best Scout: not eligible</span>
            <span className="text-xs text-[var(--muted-foreground)]">Your team&apos;s Best Scout settings do not include you, so you are not ranked. An admin chooses who is eligible.</span>
          </div>
        ) : (
          <div className="flex flex-col gap-0.5" data-testid="showcase-needs-sessions">
            <span className="font-medium">Best Scout: not ranked yet</span>
            <span className="text-xs text-[var(--muted-foreground)]">
              Complete {standing.needed - standing.sessions} more practice {standing.needed - standing.sessions === 1 ? "session" : "sessions"} this season to be ranked ({standing.sessions} of {standing.needed} so far). {seasonNote}
            </span>
          </div>
        )}
      </GlassPanel>
    </section>
  );
}

/** T-046: the titles an admin recorded for this person: Best Scout of a game (the title outlives the season). */
export function BestScoutTitles({ titles }: { titles: string[] }) {
  return (
    <section aria-label="Best Scout titles" className="flex flex-col gap-3" data-testid="achievements-titles">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Titles</h2>
      <ul className="flex flex-col gap-2">
        {titles.map((game) => (
          <li key={game}>
            <GlassPanel className="flex items-center gap-3 text-sm">
              <Trophy className="h-5 w-5 shrink-0 text-[var(--color-primary)]" aria-hidden />
              <span className="font-medium">Best Scout: {game}</span>
            </GlassPanel>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** T-047: the scout's own streaks (several achievements need one): the run in progress, the best run, and what is left for the achievement. */
export function StreaksPanel({ streaks }: { streaks: StreakCard[] }) {
  return (
    <section aria-label="Your streaks" className="flex flex-col gap-3" data-testid="achievements-streaks">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Your streaks</h2>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {streaks.map((s) => (
          <li key={s.id} data-testid={`streak-${s.id}`}>
            <GlassPanel className="flex h-full flex-col gap-2">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-col">
                  <span className="text-sm font-medium">{s.title}</span>
                  <span className="text-xs text-[var(--muted-foreground)]">{s.help}</span>
                </div>
                <div className="flex shrink-0 items-center gap-1.5 text-2xl font-semibold tabular-nums" data-testid={`streak-${s.id}-current`}>
                  {s.current > 0 && <Flame className="h-5 w-5 text-orange-400" aria-hidden />}
                  {s.current}
                  <span className="sr-only">{dayWord(s.current)} current streak</span>
                </div>
              </div>
              <Progress value={Math.min(s.current, s.goal)} max={s.goal} label={`${s.title}: ${s.current} of ${s.goal} ${dayWord(s.goal)}`} valueText={`${s.current} of ${s.goal} ${dayWord(s.goal)}`} />
              <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-[var(--muted-foreground)]">
                <span data-testid={`streak-${s.id}-status`}>{s.status}</span>
                <span data-testid={`streak-${s.id}-best`}>Best: {s.best} {dayWord(s.best)}</span>
              </div>
            </GlassPanel>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AchievementsSkeleton() {
  return (
    <div aria-busy="true" data-testid="achievements-skeleton">
      <GlassSkeletonGrid count={6} />
    </div>
  );
}

export function AchievementsError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <GlassPanel data-testid="achievements-error" role="alert" className="flex flex-col items-center gap-3 py-10 text-center text-sm">
      <AlertTriangle className="h-5 w-5 text-red-400" aria-hidden />
      <p className="text-[var(--muted-foreground)]">{message}</p>
      {onRetry && (
        <Button variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
    </GlassPanel>
  );
}

/**
 * The profile's compact section. The person it belongs to sees how many they earned, the closest next one with its bar, and "See all". Anyone else
 * sees only the person's BEST earned achievements (T-079: no counts of the rest, no bars) and, when `personUid` is given, "View all", which opens that
 * person's full list beside the viewer's own. The caller decides whether the viewer may see the profile at all.
 */
export function AchievementsCompact({ items, isSelf, personUid }: { items: AchievementItem[]; isSelf: boolean; personUid?: string }) {
  if (!isSelf) {
    const earned = bestEarned(items);
    return (
      <section aria-label="Achievements" className="flex flex-col gap-3" data-testid="profile-achievements">
        <h2 className="text-sm font-semibold">Achievements</h2>
        <GlassPanel>
          {earned.length === 0 ? (
            <p data-testid="profile-no-badges" className="text-sm text-[var(--muted-foreground)]">
              No achievements earned yet.
            </p>
          ) : (
            <ul data-testid="profile-badges" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {earned.map((i) => (
                <AchievementTile key={i.id} item={i} />
              ))}
            </ul>
          )}
          {personUid && (
            <Link href={`/people/${encodeURIComponent(personUid)}/achievements`} data-testid="profile-view-all-achievements" className="glass-pill mt-3 inline-flex min-h-11 items-center px-4 text-sm font-medium">
              View all
            </Link>
          )}
        </GlassPanel>
      </section>
    );
  }
  const { earned, total, next } = summarize(items);
  const done = earnedOnly(items);
  return (
    <section aria-label="Achievements" className="flex flex-col gap-3" data-testid="profile-achievements">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Achievements</h2>
        <span className="text-xs text-[var(--muted-foreground)]">
          {earned} of {total}
        </span>
      </div>
      <GlassPanel className="flex flex-col gap-4">
        {done.length === 0 ? (
          <p data-testid="profile-no-badges" className="text-sm text-[var(--muted-foreground)]">
            No achievements yet. They appear as practice and events add up.
          </p>
        ) : (
          <ul data-testid="profile-badges" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {done.map((i) => (
              <AchievementTile key={i.id} item={i} />
            ))}
          </ul>
        )}
        {next && (
          <div className="flex flex-col gap-1.5" data-testid="profile-next-achievement">
            <span className="text-xs font-medium">Next up: {next.def.name}</span>
            <Progress value={next.progress.current} max={next.progress.target} label={`Next achievement: ${next.def.name}`} valueText={progressText(next.def, next.progress)} />
            <span className="text-xs text-[var(--muted-foreground)]">{progressText(next.def, next.progress)}</span>
          </div>
        )}
        <Link href="/achievements" className="glass-pill inline-flex min-h-11 items-center self-start px-4 text-sm font-medium">
          See all
        </Link>
      </GlassPanel>
    </section>
  );
}

function AchievementTile({ item }: { item: AchievementItem }) {
  return (
    <li data-testid={`badge-${item.id}`} data-earned title={item.def.description} className="glass-card flex flex-col items-center gap-1.5 p-3 text-center">
      <span className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--color-primary-foreground)]" style={{ background: "var(--theme-gradient)" }}>
        <AchievementIcon name={item.def.icon} className="h-5 w-5" />
      </span>
      <span className="text-xs font-medium">{item.def.name}</span>
      <span className="sr-only">Earned. {item.def.description}</span>
    </li>
  );
}
