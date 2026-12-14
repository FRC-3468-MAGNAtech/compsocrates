"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { EVENT_CONFIG } from "@/config/event";
import { authedApi } from "@/lib/api-client";
import { currentSeasonFor } from "@/lib/events/event-status";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { assignedEventCodes, teamAssignedEventCodes } from "@/lib/profile/assigned-events";
import { computeProfileStats, type ProfileStats } from "@/lib/profile/stats";
import { useForms } from "@/lib/forms/forms-context";
import { useProgramData } from "@/lib/program/data";
import { seasonOfEntryFor, useScoutStatsSources } from "@/lib/scout-stats/use-scout-stats";
import { useOfferedTeamRescouts } from "@/lib/analytics/team-rescouts";
import { useTeamAssignmentSlots } from "@/lib/scout-status/use-assignments";
import { useTeamAssignmentDocs } from "@/lib/team-assignments/store";
import type { TeamMember } from "@/lib/team-members";
import { EMPTY_ACHIEVEMENT_CONFIG, parseAchievementConfig, type AchievementConfig } from "./config";
import type { AchievementFacts } from "./metrics";
import { personName } from "@/lib/people/display-name";
import { SHOWCASE_LIMITS, parseShowcaseSettings, recommendableMembers, showcaseFor, showcaseStandings, type ShowcaseCandidate, type ShowcaseSettings, type ShowcaseStanding, type ShowcaseStandingRow, type ShowcaseWinner } from "./showcase";
import { buildShowcaseCandidates } from "./showcase-data";
import type { AchievementBasis } from "./combine";
import { bestScoutGameName, bestScoutSeason, type BestScoutSeason } from "./showcase-season";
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
 * T-046: the team's Best Scout settings (server route, the caller's own team). A failed read leaves `settings` null and sets `failed` (T-230: My Scouting says so
 * instead of hiding the panel); it never turns the achievements into an error.
 */
export function useShowcaseSettingsState(enabled: boolean): { settings: ShowcaseSettings | null; failed: boolean } {
  const program = useProgram();
  const [state, setState] = useState<{ settings: ShowcaseSettings | null; failed: boolean }>({ settings: null, failed: false });
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    authedApi<{ settings?: unknown }>(`/api/achievements/showcase?program=${encodeURIComponent(program)}`)
      .then((res) => {
        if (!cancelled) setState({ settings: parseShowcaseSettings(res.settings), failed: false });
      })
      .catch(() => {
        if (!cancelled) setState({ settings: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, program]);
  return enabled ? state : { settings: null, failed: false };
}

/** The settings alone (null while loading or after a failed read). */
export function useShowcaseSettings(enabled: boolean): ShowcaseSettings | null {
  return useShowcaseSettingsState(enabled).settings;
}

/**
 * T-046: the season's Best Scout records for the caller's own team (server route): the SET of recommended scouts (no recommender is named), the caller's own picks,
 * whether they may recommend, and the recorded winners. `settled` turns true once the read answered OR failed: a failed read leaves empty records (the standing then
 * just has no bonus) and `error` says so; it never turns the achievements into an error.
 */
export type ShowcaseRecords = { recommended: ReadonlySet<string>; mine: string[]; canRecommend: boolean; winners: ShowcaseWinner[] };
export type ShowcaseRecordsState = { records: ShowcaseRecords; settled: boolean; error: string | null; reload: () => void };
const NO_RECORDS: ShowcaseRecords = { recommended: new Set(), mine: [], canRecommend: false, winners: [] };

export function parseShowcaseRecords(raw: unknown): ShowcaseRecords {
  if (typeof raw !== "object" || raw === null) return NO_RECORDS;
  const r = raw as Record<string, unknown>;
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : []);
  const winners = Array.isArray(r.winners)
    ? r.winners.flatMap((w): ShowcaseWinner[] => {
        if (typeof w !== "object" || w === null) return [];
        const x = w as Record<string, unknown>;
        if (typeof x.uid !== "string" || !x.uid || typeof x.seasonId !== "string") return [];
        return [{ seasonId: x.seasonId, uid: x.uid, score: typeof x.score === "number" ? x.score : null, recordedAt: typeof x.recordedAt === "number" ? x.recordedAt : null }];
      })
    : [];
  return { recommended: new Set(strings(r.recommended)), mine: strings(r.mine), canRecommend: r.canRecommend === true, winners };
}

export function useShowcaseRecords(enabled: boolean, seasonId: string): ShowcaseRecordsState {
  const program = useProgram();
  const [state, setState] = useState<{ records: ShowcaseRecords; settled: boolean; error: string | null }>({ records: NO_RECORDS, settled: false, error: null });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    authedApi<unknown>(`/api/achievements/showcase/records?program=${encodeURIComponent(program)}&season=${encodeURIComponent(seasonId)}`)
      .then((res) => {
        if (!cancelled) setState({ records: parseShowcaseRecords(res), settled: true, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ records: NO_RECORDS, settled: true, error: err instanceof Error ? err.message : "Couldn't load the recommendations." });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, program, seasonId, nonce]);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return enabled ? { ...state, reload } : { records: NO_RECORDS, settled: true, error: null, reload };
}

/** Replace the caller's own recommendations for a season (the route checks the role, the team and eligibility; this only sends). */
export async function saveMyRecommendations(program: string, seasonId: string, scoutUids: string[]): Promise<void> {
  await authedApi("/api/achievements/showcase/records", { method: "PUT", body: { program, seasonId, scoutUids } });
}

/** Record a season's winner (team admin; the route checks). */
export async function recordShowcaseWinner(program: string, seasonId: string, uid: string, score: number | null): Promise<void> {
  await authedApi("/api/achievements/showcase/records", { method: "POST", body: { program, seasonId, uid, score } });
}

/** Clear a season's recorded winner (team admin; the route checks). */
export async function clearShowcaseWinner(program: string, seasonId: string): Promise<void> {
  await authedApi("/api/achievements/showcase/records", { method: "DELETE", body: { program, seasonId } });
}

/**
 * T-234: the season Best Scout ranks now (the program config's Championship end dates decide it; the time is read once per mount). Its `seasonId` keys the
 * recommendations and the recorded winner.
 */
export function useBestScoutSeason(): BestScoutSeason {
  const { allSeasons, defaultSeasonId } = useForms();
  const { event } = useProgramConfig();
  const [now] = useState(() => Date.now());
  return useMemo(
    () => bestScoutSeason({ games: allSeasons, otherGames: event.otherGames, championshipEnds: event.championshipEnds, fallbackSeasonId: defaultSeasonId, now }),
    [allSeasons, event.otherGames, event.championshipEnds, defaultSeasonId, now]
  );
}

/** A game's name for a Best Scout title or season (an upcoming game included). */
export function useBestScoutGameName(): (seasonId: string) => string {
  const { allSeasons } = useForms();
  const { event } = useProgramConfig();
  return useCallback((seasonId: string) => bestScoutGameName(seasonId, allSeasons, event.otherGames), [allSeasons, event.otherGames]);
}

const NO_GAMES: readonly string[] = [];

/**
 * The Best Scout inputs of the whole team for the Best Scout season (T-234: its game from its start, plus practice on `relatedGames`), from the scouting sources a page
 * already loaded (null while they load). Shared by the Achievements page and the Admin Panel's season-winner block so the two work the same way (a program with its own
 * data port tells an entry's game by its form and counts entries alone).
 */
export function useShowcaseCandidates(sources: ReturnType<typeof useScoutStatsSources>, enabled: boolean, relatedGames: readonly string[] = NO_GAMES): ShowcaseCandidate[] | null {
  const season = useBestScoutSeason();
  const port = useProgramData();
  const seasonOfEntry = useMemo(() => (port ? seasonOfEntryFor(port.games.seasons) : undefined), [port]);
  return useMemo(() => {
    if (!enabled || !sources.loaded) return null;
    return buildShowcaseCandidates({
      members: sources.members,
      sessions: sources.sessions,
      entries: sources.entries,
      libraryMatchesById: sources.libraryMatchesById,
      attendance: sources.attendance,
      season,
      relatedGames,
      seasonOfEntry,
      entriesOnlyCount: port != null,
    });
  }, [enabled, sources.loaded, sources.members, sources.sessions, sources.entries, sources.libraryMatchesById, sources.attendance, season, relatedGames, seasonOfEntry, port]);
}

/** Items for given facts (null facts = still loading). */
export function useAchievementItems(facts: AchievementFacts | null, config: AchievementConfig): AchievementItem[] | null {
  const { achievementMetrics } = useProgramConfig();
  return useMemo(() => (facts ? buildItems(config, facts, achievementMetrics) : null), [facts, config, achievementMetrics]);
}

/** What a recommender sees on Scout Accuracy (T-227; it was on Achievements): the scouts they may pick (eligible, not themselves), their current picks and how to save them. */
export type RecommendTools = { choices: { uid: string; name: string }[]; selected: string[]; limit: number; save: (uids: string[]) => Promise<void> };

/**
 * T-046 / T-210: the signed-in person's own Best Scout standing for the current game, from the scouting sources a page already loaded (null while they load, or
 * with no team). Shown on Achievements and on My Scouting. Only this person's own standing leaves this hook: nobody else's number is kept.
 */
export function useMyShowcaseStanding(
  uid: string | null,
  teamId: string | null,
  sources: ReturnType<typeof useScoutStatsSources>,
  /** Records the caller already loaded, so the route is not asked twice; omitted, the hook asks it. */
  loadedRecords?: ShowcaseRecordsState
): ShowcaseStanding | null {
  return useMyShowcaseStandingState(uid, teamId, sources, loadedRecords).standing;
}

/** The same standing plus `failed` (the Best Scout settings could not be read), so a page can say so instead of showing nothing (T-230). */
export function useMyShowcaseStandingState(
  uid: string | null,
  teamId: string | null,
  sources: ReturnType<typeof useScoutStatsSources>,
  loadedRecords?: ShowcaseRecordsState
): { standing: ShowcaseStanding | null; failed: boolean } {
  const hasTeam = !!teamId;
  const { settings: showcaseSettings, failed } = useShowcaseSettingsState(hasTeam);
  const { seasonId } = useBestScoutSeason();
  const ownRecords = useShowcaseRecords(hasTeam && !loadedRecords, seasonId);
  const { records, settled } = loadedRecords ?? ownRecords;
  const candidates = useShowcaseCandidates(sources, hasTeam && !!showcaseSettings, showcaseSettings?.relatedGames);
  const standing = useMemo<ShowcaseStanding | null>(() => {
    if (!uid || !hasTeam || !candidates || !showcaseSettings || !settled) return null;
    return showcaseFor(uid, sources.members.map((m) => ({ uid: m.uid, primaryRole: m.primaryRole })), candidates, showcaseSettings, records.recommended);
  }, [uid, hasTeam, candidates, sources.members, showcaseSettings, settled, records.recommended]);
  return { standing, failed };
}

/** T-231: one row of the staff Best Scout standings, with the member's display name. */
export type NamedStandingRow = ShowcaseStandingRow & { name: string };

/**
 * T-231: the whole team's Best Scout standings for the current game, for staff (the caller passes `enabled` only for an admin, Team Coach or Team Mentor). From the
 * sources the page already loaded: no new Firestore read; the settings and records come from the server routes. Null while loading or when not enabled; `failed`
 * when the settings could not be read.
 */
export function useShowcaseStandings(
  enabled: boolean,
  sources: ReturnType<typeof useScoutStatsSources>,
  loadedRecords?: ShowcaseRecordsState
): { rows: NamedStandingRow[] | null; failed: boolean } {
  const { settings, failed } = useShowcaseSettingsState(enabled);
  const { seasonId } = useBestScoutSeason();
  const ownRecords = useShowcaseRecords(enabled && !loadedRecords, seasonId);
  const { records, settled } = loadedRecords ?? ownRecords;
  const candidates = useShowcaseCandidates(sources, enabled && !!settings, settings?.relatedGames);
  const rows = useMemo<NamedStandingRow[] | null>(() => {
    if (!enabled || !candidates || !settings || !settled) return null;
    const members = sources.members.map((m) => ({ uid: m.uid, primaryRole: m.primaryRole }));
    return showcaseStandings(members, candidates, settings, records.recommended).map((row) => ({ ...row, name: personName(row.uid, sources.members) }));
  }, [enabled, candidates, settings, settled, sources.members, records.recommended]);
  return { rows, failed: enabled && failed };
}

/**
 * T-046 / T-227: "Recommend a scout" tools for the signed-in person, from the team members a page already loaded (no new Firestore read: the Best Scout
 * settings come from their cached config read and the records from the server route). Null unless the person may recommend. A recommender picks from the
 * eligible members (never themselves); the route checks all of it again.
 */
export function useRecommendTools(
  uid: string | null,
  teamId: string | null,
  members: readonly TeamMember[],
  membersLoaded: boolean,
  /** Records the caller already loaded (Achievements), so the route is not asked twice; omitted, the hook asks it. */
  loadedRecords?: ShowcaseRecordsState
): RecommendTools | null {
  const hasTeam = !!teamId;
  const showcaseSettings = useShowcaseSettings(hasTeam);
  const { seasonId } = useBestScoutSeason();
  const program = useProgram();
  const ownRecords = useShowcaseRecords(hasTeam && !loadedRecords, seasonId);
  const { records, reload: reloadRecords } = loadedRecords ?? ownRecords;
  return useMemo<RecommendTools | null>(() => {
    if (!uid || !hasTeam || !membersLoaded || !showcaseSettings || !records.canRecommend) return null;
    if (!members.some((m) => m.uid === uid)) return null;
    const byUid = new Map(members.map((m) => [m.uid, m]));
    const choices = recommendableMembers(uid, members.map((m) => ({ uid: m.uid, primaryRole: m.primaryRole })), showcaseSettings).map((m) => ({ uid: m.uid, name: byUid.get(m.uid)?.name || "Team member" }));
    return {
      choices,
      selected: records.mine.filter((u) => choices.some((c) => c.uid === u)),
      limit: SHOWCASE_LIMITS.recommendationsPerRecommender,
      save: async (uids) => {
        await saveMyRecommendations(program, seasonId, uids);
        reloadRecords();
      },
    };
  }, [uid, hasTeam, membersLoaded, members, showcaseSettings, records.canRecommend, records.mine, program, seasonId, reloadRecords]);
}

export type MyAchievements =
  | { status: "loading" }
  | { status: "error"; message: string }
  | {
      status: "ready";
      items: AchievementItem[];
      streaks: StreakCard[];
      settingsError: string | null;
      noTeam: boolean;
      showcase: ShowcaseStanding | null;
      /** Null unless the person may recommend. The page shows it only to a recommender who cannot open Scout Accuracy, where it lives (T-227). */
      recommend: RecommendTools | null;
      /** The seasons (games) this person was recorded as Best Scout, by game name. */
      titles: string[];
      /** T-380: the person's work in this program, to add another program's to, and the team's settings. */
      basis: AchievementBasis;
      config: AchievementConfig;
    };

/**
 * The signed-in person's own achievements, with progress. No team: nothing is read from a team and every achievement shows at zero
 * (the page explains what unlocks them). A failed scouting read is an error, never an empty list.
 */
export function useMyAchievements(uid: string | null, teamId: string | null): MyAchievements {
  const { stats, sources, settings, sourceError, hasTeam } = useAchievementStats(uid, teamId, true);
  const { seasonId: bestScoutSeasonId } = useBestScoutSeason();
  const gameName = useBestScoutGameName();
  const recordsState = useShowcaseRecords(hasTeam, bestScoutSeasonId);
  const { records } = recordsState;

  const showcase = useMyShowcaseStanding(uid, teamId, sources, recordsState);

  const recommend = useRecommendTools(uid, teamId, sources.members, sources.loaded, recordsState);
  const titles = useMemo(() => (uid ? records.winners.filter((w) => w.uid === uid).map((w) => gameName(w.seasonId)) : []), [uid, records.winners, gameName]);

  const facts: AchievementFacts | null = stats?.achievementFacts ?? null;
  const streaks = useMemo(() => (stats ? buildStreakCards({ practice: { current: stats.streak, longest: stats.longestStreak }, perfectTrial: stats.perfectTrialStreak }) : null), [stats]);
  const items = useAchievementItems(facts, settings.config);
  if (sourceError) return { status: "error", message: sourceError };
  if (!items || !streaks || !stats || settings.status === "loading") return { status: "loading" };
  return { status: "ready", items, streaks, settingsError: settings.status === "error" ? settings.error : null, noTeam: !hasTeam, showcase, recommend, titles, basis: stats.achievementBasis, config: settings.config };
}

/** T-380: one program's part of the combined Achievements page (its team's settings and the person's work there), for a program other than the page's own. */
export type AchievementPartState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; config: AchievementConfig; basis: AchievementBasis; noTeam: boolean; settingsError: string | null };

/**
 * The same reads as `useMyAchievements` for the program in context, without Best Scout (it ranks inside one team and game, so it stays on its own program).
 * Nothing is read until `enabled` (the page loads another program only when the person picks it).
 */
export function useAchievementPart(uid: string | null, teamId: string | null, enabled: boolean): AchievementPartState {
  const { stats, settings, sourceError } = useAchievementStats(uid, teamId, enabled);
  return useMemo<AchievementPartState>(() => {
    if (!enabled) return { status: "loading" };
    if (sourceError) return { status: "error", message: sourceError };
    if (!stats || settings.status === "loading") return { status: "loading" };
    return { status: "ready", config: settings.config, basis: stats.achievementBasis, noTeam: !teamId, settingsError: settings.status === "error" ? settings.error : null };
  }, [enabled, sourceError, stats, settings.status, settings.config, settings.error, teamId]);
}

/** The person's stats and the team's achievement settings for the program in context. `enabled` false reads nothing. */
function useAchievementStats(uid: string | null, teamIdIn: string | null, enabled: boolean) {
  const teamId = enabled ? teamIdIn : null;
  const { event: eventRules } = useProgramConfig();
  // T-215: a failed re-scout's alliance leaves the scouts' accuracy (Best Scout included), as on Scout Accuracy and My Scouting.
  const rescouts = useOfferedTeamRescouts(teamId);
  const sources = useScoutStatsSources(teamId, "include", rescouts);
  const settings = useAchievementConfig(enabled);
  const [nowMs] = useState(() => Date.now());
  const hasTeam = !!teamId;
  // "Events attended" follows Assignments and the attendance lists here exactly as it does on the profile (T-054, T-226), so the two pages never disagree.
  const { slotsByEvent, loaded: slotsLoaded } = useTeamAssignmentSlots(teamId);
  const { docs: teamAssignmentDocs, loaded: teamDocsLoaded } = useTeamAssignmentDocs(teamId);
  const assigned = useMemo(() => (uid ? assignedEventCodes({ uid, slotsByEvent, teamDocs: teamAssignmentDocs }) : []), [uid, slotsByEvent, teamAssignmentDocs]);
  const teamAssigned = useMemo(() => teamAssignedEventCodes({ slotsByEvent, teamDocs: teamAssignmentDocs }), [slotsByEvent, teamAssignmentDocs]);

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
      teamAssignedEventCodes: teamAssigned,
      now: new Date(nowMs),
      eventScope: { season: currentSeasonFor(eventRules.seasonKind, nowMs, EVENT_CONFIG.season), keyShape: eventRules.keyShape },
    });
  }, [uid, hasTeam, sources.loaded, slotsLoaded, teamDocsLoaded, sources.members, sources.sessions, sources.entries, sources.libraryMatchesById, sources.attendance, assigned, teamAssigned, nowMs, eventRules.seasonKind, eventRules.keyShape]);

  const failure = hasTeam ? (sources.sourceErrors[0] ?? null) : null;
  const sourceError = failure ? `${failure.title}. Check your connection and reload the page.` : null;
  return { stats, sources, settings, sourceError, hasTeam };
}
