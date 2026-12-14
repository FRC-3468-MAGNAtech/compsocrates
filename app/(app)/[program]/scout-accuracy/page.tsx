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
import { ScoutBestScout } from "@/components/achievements/scout-best-scout";
import { useBestScoutSeason, useRecommendTools, useShowcaseRecords, useShowcaseStandings } from "@/lib/achievements/use-achievements";
import { rescoutChecks, scoutRescoutMarks, verifiedEntryIds } from "@/lib/analytics/rescout-checks";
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
import { GradeTable } from "@/components/scout-stats/grade-table";
import { canSeeGrades, estimateGrades, exemplarSimilarities, gradeMatchOptions } from "@/lib/scout-stats/grade-estimate";
import { useProgramData } from "@/lib/program/data";
import { loadAllLeftOut, saveLeftOut } from "@/lib/scout-stats/grade-left-out";
import { normalizeEventKey } from "@/config/event";
import { cn } from "@/lib/utils";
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

  // T-099: the re-scout checks, only in a program that has Accuracy Verification (one query of the team's re-scouts, remembered for a few minutes).
  // T-201: they also leave a failed alliance out of its scouts' accuracy.
  const programConfig = useProgramConfig();
  // T-231: the full Best Scout standings, for the same staff who see the re-scout flags (admins, Team Coaches, Team Mentors).
  // T-221: from the effective roles, so a Team Mentor without Team Coach powers sees neither.
  const effectiveProfile = useEffectiveProfile();
  const showStandings = !!teamId && canSeeRescoutFlags(effectiveProfile);
  // T-198: practice sessions are verified too, so the re-scouts are read on every tab (T-215: the standings use them as well).
  const rescoutsOffered = !programConfig.unavailablePaths.includes(ACCURACY_VERIFICATION_PATH);
  const teamRescouts = useTeamRescouts(teamId, rescoutsOffered);

  // T-377 (the owner, 2026-12-13): matches left out of Real Event accuracy and the grade, one list per event, saved in this browser
  // (lib/scout-stats/grade-left-out.ts). The Event filter's single event is the one being edited.
  const gradeEvent = eventFilter.length === 1 ? eventFilter[0] : null;
  const [leftOutState, setLeftOutState] = useState<Map<string, Set<string>> | null>(null);
  const leftOutAll = useMemo(() => leftOutState ?? (teamId ? loadAllLeftOut(teamId) : new Map<string, Set<string>>()), [leftOutState, teamId]);
  const leftOut = useMemo(() => (gradeEvent ? (leftOutAll.get(normalizeEventKey(gradeEvent)) ?? new Set<string>()) : new Set<string>()), [leftOutAll, gradeEvent]);
  const setLeftOut = (next: Set<string>) => {
    if (!gradeEvent || !teamId) return;
    const all = new Map(leftOutAll);
    if (next.size === 0) all.delete(normalizeEventKey(gradeEvent));
    else all.set(normalizeEventKey(gradeEvent), next);
    setLeftOutState(all);
    saveLeftOut(teamId, gradeEvent, next);
  };
  const toggleLeftOut = (key: string) => {
    const next = new Set(leftOut);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setLeftOut(next);
  };
  const [pickerOpen, setPickerOpen] = useState(false);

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
    leftOutMatches: leftOutAll,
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

  // Each tab's marks: Real Event the live alliances, Trial and Competitive the practice sessions of that mode (T-198).
  const checks = useMemo(
    () => (teamRescouts.length === 0 ? undefined : rescoutChecks(teamRescouts, sources.entries, programConfig.event.allianceSize)),
    [teamRescouts, sources.entries, programConfig.event.allianceSize]
  );
  const rescoutMarks = useMemo(() => (checks ? scoutRescoutMarks(checks, category) : undefined), [checks, category]);
  // T-368: a check beside a 75%+ accuracy of a verified alliance in the scout's details.
  const verified = useMemo(() => verifiedEntryIds(checks), [checks]);
  const showRescoutFlags = canSeeRescoutFlags(effectiveProfile);

  // T-377: the Grade view of Real Event, for admins and Team Coaches; one competition at a time (the Real Event calculation's event).
  const gradesAllowed = canSeeGrades(effectiveProfile);
  const [gradeOn, setGradeOn] = useState(false);
  const showGrades = gradesAllowed && gradeOn && category === "real-event";
  // The event graded is the one picked in the Event filter (exactly one); see gradeEvent above.
  const gamePlugins = useProgramData()?.games.plugins;
  const leaveOutOffered = gradesAllowed && category === "real-event";
  const matchOptions = useMemo(() => (leaveOutOffered && gradeEvent ? gradeMatchOptions(sources.entries, gradeEvent) : []), [leaveOutOffered, gradeEvent, sources.entries]);
  const grades = useMemo(
    () =>
      showGrades && gradeEvent && result
        ? estimateGrades({
            eventCode: gradeEvent,
            scouts: result.rows.map((r) => ({ uid: r.uid, name: r.name })),
            entries: sources.entries,
            sessions: sources.sessions,
            checks,
            exemplar: exemplarSimilarities({ entries: sources.entries, rescouts: teamRescouts, eventCode: gradeEvent, allianceSize: programConfig.event.allianceSize, plugins: gamePlugins, leftOut }),
            leftOut,
          })
        : [],
    [showGrades, gradeEvent, result, sources.entries, sources.sessions, checks, teamRescouts, programConfig.event.allianceSize, gamePlugins, leftOut]
  );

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

          {gradesAllowed && category === "real-event" && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                aria-pressed={gradeOn}
                onClick={() => setGradeOn((on) => !on)}
                data-testid="grade-toggle"
                className={cn(
                  "glass-pill inline-flex min-h-11 items-center px-4 text-sm font-medium",
                  gradeOn ? "text-[var(--color-primary-foreground)]" : "text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                )}
                style={gradeOn ? { background: "var(--theme-gradient)" } : undefined}
              >
                Grade
              </button>
              {leaveOutOffered && gradeEvent && (
                <button
                  type="button"
                  aria-expanded={pickerOpen}
                  onClick={() => setPickerOpen((o) => !o)}
                  data-testid="grade-leave-out"
                  className="glass-pill inline-flex min-h-11 items-center px-4 text-sm font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)]"
                >
                  Leave out matches{leftOut.size > 0 ? ` (${leftOut.size})` : ""}
                </button>
              )}
              {!gradeEvent && leftOutAll.size > 0 && (
                <span className="text-xs text-[var(--muted-foreground)]" data-testid="left-out-note">
                  Some matches are left out of Real Event accuracy in this browser ({[...leftOutAll.entries()].map(([event, keys]) => `${event}: ${keys.size}`).join(", ")}). Pick that event in the Event filter to change it.
                </span>
              )}
              {showGrades && (
                <span className="text-xs text-[var(--muted-foreground)]">
                  An estimate out of 100 for one competition. Full points at each pass mark, never below half; * means no data, not counted against.
                </span>
              )}
            </div>
          )}

          {leaveOutOffered && gradeEvent && pickerOpen && (
            <GlassPanel className="flex flex-col gap-3 text-sm" data-testid="grade-leave-out-panel">
              <p className="text-[var(--muted-foreground)]">
                Matches picked here are left out of Real Event accuracy on this page and of the grade&apos;s 75%+, Real Event, re-scout and growth criteria (they still count as forms for &quot;Did the job&quot;). The choice is saved in this browser for this event; no entry is changed, and other pages and devices are not affected.
              </p>
              <div className="flex flex-wrap gap-2">
                {matchOptions.map((m) => {
                  const out = leftOut.has(m.key);
                  return (
                    <button
                      key={m.key}
                      type="button"
                      aria-pressed={out}
                      onClick={() => toggleLeftOut(m.key)}
                      className={cn(
                        "min-h-11 min-w-11 rounded-full border px-3 text-xs font-medium",
                        out ? "border-transparent text-[var(--color-primary-foreground)] line-through" : "border-[var(--glass-border)] text-[var(--foreground)]"
                      )}
                      style={out ? { background: "var(--theme-gradient)" } : undefined}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
              {leftOut.size > 0 && (
                <button type="button" onClick={() => setLeftOut(new Set())} className="min-h-11 self-start text-xs text-[var(--muted-foreground)] underline">
                  Put every match back
                </button>
              )}
            </GlassPanel>
          )}

          <GlassPanel>
            {showGrades ? (
              gradeEvent ? (
                <GradeTable grades={grades} eventName={eventOptions.find((e) => e.eventCode === gradeEvent)?.eventName ?? gradeEvent} />
              ) : (
                <p className="p-6 text-center text-sm text-[var(--muted-foreground)]">Pick one event in the Event filter to grade that competition.</p>
              )
            ) : (
              <LeaderboardTable category={category} rows={result.rows} onViewDetails={setSelectedUid} rescoutMarks={rescoutMarks} showRescoutFlags={showRescoutFlags} />
            )}
          </GlassPanel>

          {result.unassigned && (result.unassigned.sessions > 0 || result.unassigned.entries > 0) && <UnassignedRow category={category} stats={result.unassigned} />}
        </>
      )}

      {/* T-378: Best Scout and "Recommend a scout" are inside each scout's details now (the separate panels below the table are gone). */}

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
          verifiedEntryIds={verified}
          bestScout={
            selectedDetail ? (
              <ScoutBestScout key={selectedDetail.uid} uid={selectedDetail.uid} name={selectedDetail.name} showStandings={showStandings} rows={standings.rows} failed={standings.failed} recommend={recommend} />
            ) : undefined
          }
        />
      )}
    </div>
  );
}
