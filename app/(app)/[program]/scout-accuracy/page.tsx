"use client";

import { useMemo, useState } from "react";
import { Target } from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { CategoryTabs } from "@/components/scout-stats/category-tabs";
import { SummaryStats } from "@/components/scout-stats/summary-stats";
import { FiltersBar } from "@/components/scout-stats/filters-bar";
import { LeaderboardTable } from "@/components/scout-stats/leaderboard-table";
import { ScoutDetailsDialog } from "@/components/scout-stats/scout-details-dialog";
import { UnassignedRow } from "@/components/scout-stats/unassigned-row";
import Link from "@/components/program/link";
import { useAuth } from "@/lib/auth";
import { useEffectiveProfile, usePageAccess } from "@/lib/page-access/store";
import { RecommendPanel } from "@/components/achievements/recommend-panel";
import { StandingsPanel } from "@/components/achievements/standings-panel";
import { useBestScoutSeason, useRecommendTools, useShowcaseRecords, useShowcaseStandings } from "@/lib/achievements/use-achievements";
import { rescoutChecks, scoutRescoutMarks } from "@/lib/analytics/rescout-checks";
import { ACCURACY_VERIFICATION_PATH } from "@/lib/analytics/rescout-flow";
import { useTeamRescouts } from "@/lib/analytics/team-rescouts";
import { useProgramConfig } from "@/lib/program/context";
import { canSeeRescoutFlags, flagSummary } from "@/lib/scout-stats/rescout-marks";
import { usePermissions } from "@/lib/permissions";
import type { RoleId } from "@/lib/roles";
import { teamRoleOptions } from "@/lib/scout-stats/team-roles";
import { useRealEventOptions, useScoutStats } from "@/lib/scout-stats/use-scout-stats";
import { useActiveEvents } from "@/lib/active-event";
import { GameSelect } from "@/components/scout-stats/game-select";
import { useForms } from "@/lib/forms/forms-context";
import { orderPrimaryFirst } from "@/lib/active-events";
import type { RankingBasisId, RealEventCalculationScope, ScoutCategory } from "@/lib/scout-stats/types";

const GUEST_ACCURACY_PAGE_ID = "guest-scout-accuracy";
const GUEST_ACCURACY_PATH = "/scout-accuracy/guests";

export default function ScoutAccuracyPage() {
  const { user, profile } = useAuth();
  const { can } = usePermissions();
  const pageAccess = usePageAccess();
  const teamId = profile?.teamId ?? null;

  const [category, setCategory] = useState<ScoutCategory>("trial");
  const [roleFilter, setRoleFilter] = useState<RoleId[]>([]);
  const [eventFilter, setEventFilter] = useState<string[]>([]);
  const [rankingBasis, setRankingBasis] = useState<RankingBasisId>("preserve");
  const [realEventScope, setRealEventScope] = useState<RealEventCalculationScope>({ eventCode: null, variant: "plain" });
  const [selectedUid, setSelectedUid] = useState<string | null>(null);
  // Practice accuracy is averaged one game at a time, as in the old app (REBUILT by default); "" counts every game.
  // The games are the active program's (a one-game program shows its game, disabled).
  const { seasons, defaultSeasonId } = useForms();
  const [seasonId, setSeasonId] = useState<string>(defaultSeasonId);

  // "Role Leaderboard"/"Event Leaderboard"/"both" only make sense while
  // their matching filter is actually active — derived here (not corrected
  // via an effect) so turning a filter back on restores the user's last
  // choice instead of permanently forgetting it.
  const roleActive = roleFilter.length > 0;
  const eventActive = eventFilter.length > 0;
  const effectiveRankingBasis: RankingBasisId =
    (rankingBasis === "role" && !roleActive) ||
    (rankingBasis === "event" && !eventActive) ||
    (rankingBasis === "both" && !(roleActive && eventActive))
      ? "preserve"
      : rankingBasis;

  // T-099: the re-scout checks, on Real Event only and only in a program that has Accuracy Verification (one query of the team's re-scouts, remembered for a few minutes).
  // T-201: they also leave a failed alliance out of its scouts' accuracy.
  const programConfig = useProgramConfig();
  // T-231: the full Best Scout standings, for the same staff who see the re-scout flags (admins, Team Coaches, Team Mentors).
  // T-221: from the effective roles, so a Team Mentor without Team Coach powers sees neither.
  const effectiveProfile = useEffectiveProfile();
  const showStandings = !!teamId && canSeeRescoutFlags(effectiveProfile);
  // T-215: the standings leave a failed re-scout's alliance out too, so the re-scouts are also read on the practice tabs when the standings show.
  const rescoutsOffered = (category === "real-event" || showStandings) && !programConfig.unavailablePaths.includes(ACCURACY_VERIFICATION_PATH);
  const teamRescouts = useTeamRescouts(teamId, rescoutsOffered);

  const { result, loaded, sources } = useScoutStats({
    teamId,
    category,
    roleFilter,
    eventFilter,
    rankingBasis: effectiveRankingBasis,
    realEventScope,
    seasonId: seasonId || null,
    // Data that belongs to no member is only shown to an admin.
    includeUnassigned: can("manageScoutData"),
    rescouts: teamRescouts,
  });
  // Cross-event page: reads every selected event, archived ones included (archiving only affects event pickers).
  const { allEvents: activeEvents, storedPrimaryCode: primaryCode } = useActiveEvents();
  const orderedActiveEvents = useMemo(() => orderPrimaryFirst({ events: activeEvents, primaryCode }), [activeEvents, primaryCode]);
  const eventOptions = useRealEventOptions(sources.entries, orderedActiveEvents);

  // The Role filter offers only roles some member holds (T-059).
  const roleOptions = useMemo(() => teamRoleOptions(sources.members), [sources.members]);

  // The Best Scout records are asked once and shared by Recommend a scout and the standings.
  // T-234: keyed by the Best Scout season's game, not the forms' default game.
  const bestScoutSeason = useBestScoutSeason();
  const showcaseRecords = useShowcaseRecords(!!teamId, bestScoutSeason.seasonId);
  const recommend = useRecommendTools(user?.uid ?? null, teamId, sources.members, loaded, showcaseRecords);
  const standings = useShowcaseStandings(showStandings, sources, showcaseRecords);

  const sessionsById = useMemo(() => new Map(sources.sessions.map((s) => [s.id, s])), [sources.sessions]);

  // The marks stay on Real Event only (the re-scouts may also be loaded on the practice tabs for the standings, T-215).
  const rescoutMarks = useMemo(
    () => (category !== "real-event" || teamRescouts.length === 0 ? undefined : scoutRescoutMarks(rescoutChecks(teamRescouts, sources.entries, programConfig.event.allianceSize))),
    [category, teamRescouts, sources.entries, programConfig.event.allianceSize]
  );
  const showRescoutFlags = canSeeRescoutFlags(effectiveProfile);

  const selectedDetail = selectedUid ? (result?.detailsByUid.get(selectedUid) ?? null) : null;
  const allSessionsForSelectedScout = useMemo(
    () =>
      selectedUid && category !== "real-event"
        ? sources.sessions.filter((s) => s.uid === selectedUid && s.kind === "solo" && s.mode === category)
        : [],
    [sources.sessions, selectedUid, category]
  );

  return (
    <div className="flex flex-col gap-6">
      <GlassPanel strong className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl" style={{ background: "rgba(var(--glow), 0.16)" }}>
          <Target className="h-5 w-5" style={{ color: "var(--color-primary)" }} />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold">Scout Accuracy</h1>
          <p className="text-sm text-[var(--muted-foreground)]">How consistent each scout&apos;s data has been.</p>
        </div>
        {/* T-102: Guest Scout Accuracy has no sidebar item for the team; it is reached from here (shown only to someone who can open it). T-207: a pill button. */}
        {pageAccess.can(GUEST_ACCURACY_PAGE_ID) && (
          <Link href={GUEST_ACCURACY_PATH} className="glass-pill inline-flex min-h-11 shrink-0 items-center px-4 text-sm font-medium" data-testid="guest-accuracy-link">
            Guest Scout Accuracy
          </Link>
        )}
      </GlassPanel>

      <div className="flex flex-wrap items-center gap-3">
        <CategoryTabs value={category} onChange={setCategory} />
        <GameSelect id="accuracy-game" value={seasonId} onChange={setSeasonId} seasons={seasons} />
      </div>

      {/* Each source names its own failure; the rest of the page still renders what it has. */}
      {sources.sourceErrors.map((e) => (
        <GlassPanel key={e.source} role="alert" className="flex flex-col gap-1 text-sm">
          <div className="font-semibold">{e.title}</div>
          <div className="text-[var(--muted-foreground)]">
            {e.failure.code}: {e.failure.message}
            {e.failure.path ? ` (${e.failure.path})` : ""}. The numbers below may be incomplete.
          </div>
        </GlassPanel>
      ))}

      {!loaded || !result ? (
        <div className="glass-card h-64 animate-pulse" />
      ) : (
        <>
          <SummaryStats category={category} summary={result.summary} />

          <FiltersBar
            category={category}
            roleFilter={roleFilter}
            onRoleFilterChange={setRoleFilter}
            roleOptions={roleOptions}
            eventOptions={eventOptions}
            eventFilter={eventFilter}
            onEventFilterChange={setEventFilter}
            rankingBasis={effectiveRankingBasis}
            onRankingBasisChange={setRankingBasis}
            realEventScope={realEventScope}
            onRealEventScopeChange={setRealEventScope}
          />

          {category !== "real-event" && sources.sessions.length === 0 && sources.sourceErrors.every((e) => e.source !== "sessions") && (
            <GlassPanel className="text-center text-sm text-[var(--muted-foreground)]">No practice sessions yet</GlassPanel>
          )}

          <GlassPanel>
            <LeaderboardTable category={category} rows={result.rows} onViewDetails={setSelectedUid} rescoutMarks={rescoutMarks} showRescoutFlags={showRescoutFlags} />
          </GlassPanel>

          {result.unassigned && (result.unassigned.sessions > 0 || result.unassigned.entries > 0) && <UnassignedRow category={category} stats={result.unassigned} />}
        </>
      )}

      {/* T-227: "Recommend a scout" (Best Scout bonus) lives here, collapsed, for whoever may recommend; it was on Achievements. */}
      {recommend && <RecommendPanel tools={recommend} />}
      {showStandings && <StandingsPanel rows={standings.rows} failed={standings.failed} />}

      {teamId && user && (
        <ScoutDetailsDialog
          open={selectedUid !== null}
          onOpenChange={(open) => !open && setSelectedUid(null)}
          category={category}
          detail={selectedDetail}
          sessionsById={sessionsById}
          canManage={can("manageScoutData")}
          teamId={teamId}
          actorUid={user.uid}
          actorName={profile?.name ?? ""}
          allSessionsForScout={allSessionsForSelectedScout}
          rescoutLines={showRescoutFlags && selectedUid ? flagSummary(rescoutMarks?.get(selectedUid)).lines : undefined}
        />
      )}
    </div>
  );
}
