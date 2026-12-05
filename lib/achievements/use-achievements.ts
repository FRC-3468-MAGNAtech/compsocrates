"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { EVENT_CONFIG } from "@/config/event";
import { authedApi } from "@/lib/api-client";
import { currentSeasonFor } from "@/lib/events/event-status";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { assignedEventCodes } from "@/lib/profile/assigned-events";
import { computeProfileStats, type ProfileStats } from "@/lib/profile/stats";
import { useForms } from "@/lib/forms/forms-context";
import { useProgramData } from "@/lib/program/data";
import { seasonOfEntryFor, useScoutStatsSources } from "@/lib/scout-stats/use-scout-stats";
import { useTeamAssignmentSlots } from "@/lib/scout-status/use-assignments";
import { useTeamAssignmentDocs } from "@/lib/team-assignments/store";
import { EMPTY_ACHIEVEMENT_CONFIG, parseAchievementConfig, type AchievementConfig } from "./config";
import type { AchievementFacts } from "./metrics";
import { parseShowcaseSettings, showcaseFor, type ShowcaseSettings, type ShowcaseStanding } from "./showcase";
import { buildShowcaseCandidates } from "./showcase-data";
import { buildStreakCards, type StreakCard } from "./streaks";
import { buildItems, type AchievementItem } from "./view";

// Session 8: the browser side of achievements. The team's settings come from the server route (the Admin SDK reads the document; no client rule),
// and the numbers from the same stats the profile page computes. Both programs use this one hook.

export type AchievementConfigState = { config: AchievementConfig; status: "loading" | "ready" | "error"; error: string | null; reload: () => void };

/** The effective settings for the caller's active team. A failed read keeps the built-ins (names are cosmetic) and says so. */
export function useAchievementConfig(enabled = true): AchievementConfigState {
  const program = useProgram();
  const [state, setState] = useState<{ config: AchievementConfig; status: "loading" | "ready" | "error"; error: string | null }>({ config: EMPTY_ACHIEVEMENT_CONFIG, status: "loading", error: null });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    authedApi<{ config?: unknown }>(`/api/achievements/config?program=${encodeURIComponent(program)}`)
      .then((res) => {
        if (!cancelled) setState({ config: parseAchievementConfig(res.config), status: "ready", error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ config: EMPTY_ACHIEVEMENT_CONFIG, status: "error", error: err instanceof Error ? err.message : "Couldn't load the achievement settings." });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, program, nonce]);

  const reload = useCallback(() => {
    setState((s) => ({ ...s, status: "loading" }));
    setNonce((n) => n + 1);
  }, []);
  return { ...state, reload };
}

/**
 * T-046: the team's Best Scout settings (server route, the caller's own team). A failed read is `null`: the standing is a bonus on the page, so it just does not show
 * (it never turns the achievements into an error).
 */
export function useShowcaseSettings(enabled: boolean): ShowcaseSettings | null {
  const program = useProgram();
  const [settings, setSettings] = useState<ShowcaseSettings | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    authedApi<{ settings?: unknown }>(`/api/achievements/showcase?program=${encodeURIComponent(program)}`)
      .then((res) => {
        if (!cancelled) setSettings(parseShowcaseSettings(res.settings));
      })
      .catch(() => {
        if (!cancelled) setSettings(null);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, program]);
  return enabled ? settings : null;
}

/** Items for given facts (null facts = still loading). */
export function useAchievementItems(facts: AchievementFacts | null, config: AchievementConfig): AchievementItem[] | null {
  const { achievementMetrics } = useProgramConfig();
  return useMemo(() => (facts ? buildItems(config, facts, achievementMetrics) : null), [facts, config, achievementMetrics]);
}

export type MyAchievements =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; items: AchievementItem[]; streaks: StreakCard[]; settingsError: string | null; noTeam: boolean; showcase: ShowcaseStanding | null };

/**
 * The signed-in person's own achievements, with progress. No team: nothing is read from a team and every achievement shows at zero
 * (the page explains what unlocks them). A failed scouting read is an error, never an empty list.
 */
export function useMyAchievements(uid: string | null, teamId: string | null): MyAchievements {
  const { event: eventRules } = useProgramConfig();
  const sources = useScoutStatsSources(teamId);
  const settings = useAchievementConfig(true);
  const [nowMs] = useState(() => Date.now());
  const hasTeam = !!teamId;
  const showcaseSettings = useShowcaseSettings(hasTeam);
  const { defaultSeasonId } = useForms();
  // A program with its own data port tells an entry's game by its form and counts entries alone (the same rules Scout Accuracy uses).
  const port = useProgramData();
  const seasonOfEntry = useMemo(() => (port ? seasonOfEntryFor(port.games.seasons) : undefined), [port]);
  // "Events attended" follows Assignments here exactly as it does on the profile (T-054), so the two pages never disagree.
  const { slotsByEvent, loaded: slotsLoaded } = useTeamAssignmentSlots(teamId);
  const { docs: teamAssignmentDocs, loaded: teamDocsLoaded } = useTeamAssignmentDocs(teamId);
  const assigned = useMemo(() => (uid ? assignedEventCodes({ uid, slotsByEvent, teamDocs: teamAssignmentDocs }) : []), [uid, slotsByEvent, teamAssignmentDocs]);

  const stats = useMemo<ProfileStats | null>(() => {
    if (!uid) return null;
    if (!hasTeam) {
      return computeProfileStats({ uid, members: [], sessions: [], entries: [], libraryMatchesById: new Map(), attendance: [], assignedEventCodes: [], now: new Date(nowMs), eventScope: { season: currentSeasonFor(eventRules.seasonKind, nowMs, EVENT_CONFIG.season), keyShape: eventRules.keyShape } });
    }
    if (!sources.loaded || !slotsLoaded || !teamDocsLoaded) return null;
    return computeProfileStats({
      uid,
      members: sources.members,
      sessions: sources.sessions,
      entries: sources.entries,
      libraryMatchesById: sources.libraryMatchesById,
      attendance: sources.attendance,
      assignedEventCodes: assigned,
      now: new Date(nowMs),
      eventScope: { season: currentSeasonFor(eventRules.seasonKind, nowMs, EVENT_CONFIG.season), keyShape: eventRules.keyShape },
    });
  }, [uid, hasTeam, sources.loaded, slotsLoaded, teamDocsLoaded, sources.members, sources.sessions, sources.entries, sources.libraryMatchesById, sources.attendance, assigned, nowMs, eventRules.seasonKind, eventRules.keyShape]);

  // Only this person's own standing leaves this block: nobody else's number is kept.
  const showcase = useMemo<ShowcaseStanding | null>(() => {
    if (!uid || !hasTeam || !sources.loaded || !showcaseSettings) return null;
    const candidates = buildShowcaseCandidates({
      members: sources.members,
      sessions: sources.sessions,
      entries: sources.entries,
      libraryMatchesById: sources.libraryMatchesById,
      attendance: sources.attendance,
      seasonId: defaultSeasonId,
      seasonOfEntry,
      entriesOnlyCount: port != null,
    });
    return showcaseFor(uid, sources.members.map((m) => ({ uid: m.uid, primaryRole: m.primaryRole })), candidates, showcaseSettings);
  }, [uid, hasTeam, sources.loaded, sources.members, sources.sessions, sources.entries, sources.libraryMatchesById, sources.attendance, showcaseSettings, defaultSeasonId, seasonOfEntry, port]);

  const facts: AchievementFacts | null = stats?.achievementFacts ?? null;
  const streaks = useMemo(() => (stats ? buildStreakCards({ practice: { current: stats.streak, longest: stats.longestStreak }, perfectTrial: stats.perfectTrialStreak }) : null), [stats]);
  const items = useAchievementItems(facts, settings.config);
  const sourceError = hasTeam ? (sources.sourceErrors[0] ?? null) : null;
  if (sourceError) return { status: "error", message: `${sourceError.title}. Check your connection and reload the page.` };
  if (!items || !streaks || settings.status === "loading") return { status: "loading" };
  return { status: "ready", items, streaks, settingsError: settings.status === "error" ? settings.error : null, noTeam: !hasTeam, showcase };
}
