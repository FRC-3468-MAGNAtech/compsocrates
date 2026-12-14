"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, ChevronLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "@/components/program/link";
import { useRouter, useSearchParams } from "@/lib/program/navigation";
import { ACCURACY_VERIFICATION_PATH, RESCOUT_PROBLEM_TEXT, findRescoutRow, rescoutTargetOf, type RescoutTarget } from "@/lib/analytics/rescout-flow";
import { getRescout } from "@/lib/analytics/use-accuracy-rescouts";
import type { Rescout } from "@/lib/analytics/rescouts";
import { RescoutResult } from "@/components/practice/rescout-result";
import { gameSeasonId } from "@/lib/scout-stats/game-filter";
import { ChipSummary } from "@/components/practice/chip-summary";
import { ResumeBanner } from "@/components/practice/resume-banner";
import { SeasonSelect } from "@/components/practice/season-select";
import { ModeSelect } from "@/components/practice/mode-select";
import { DifficultySelect } from "@/components/practice/difficulty-select";
import { MatchSelect } from "@/components/practice/match-select";
import { SessionScreen } from "@/components/practice/session-screen";
import { ResultsScreen } from "@/components/practice/results-screen";
import { LiveFlow, type ResumePendingRobot } from "@/components/practice/live/live-flow";
import { PresencePanel } from "@/components/practice/live/presence-panel";
import { PendingRobotsList } from "@/components/practice/live/pending-robots-list";
import { LobbyFlow } from "@/components/practice/lobby/lobby-flow";
import { useAuth } from "@/lib/auth";
import { useTeamDoc } from "@/lib/team";
import { detectPlatform } from "@/lib/platform";
import { UnreadableSessionsNotice } from "@/components/practice/unreadable-sessions-notice";
import { useForms } from "@/lib/forms/forms-context";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { useProgramData } from "@/lib/program/data";
import { usePersonalMode } from "@/lib/personal/context";
import { SharePracticePrompt } from "@/components/personal/share-practice-prompt";
import { PERSONAL_PRACTICE_TEXT } from "@/lib/personal/strings";
import { useLibraryMatchesBySeason } from "@/lib/match-library";
import { useMyActiveLobbyId } from "@/lib/lobby";
import { useTeamActiveLiveScouts } from "@/lib/live-presence";
import type { Difficulty } from "@/lib/difficulty";
import { buildMatchRows, type MatchRow } from "@/lib/practice-match-rows";
import {
  claimSessionId,
  deletePracticeSession,
  getPracticeSession,
  updatePracticeSession,
  useOwnPausedSession,
  usePracticeSession,
  useTeamLiveSessions,
  type PracticeSession,
  type SessionMode,
} from "@/lib/practice-sessions";
import { GlassPanel } from "@/components/ui/glass-panel";
import { DraftBanner } from "@/components/practice/draft-banner";
import { clearDraft, draftStillOpen, readDraft, type PracticeDraft } from "@/lib/practice-draft";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cleanGuestName } from "@/lib/scout-stats/guests";
import { LoadError } from "@/components/practice/load-error";
import { describeFirestoreError, type FirestoreFailure } from "@/lib/firestore-errors";

type Step = "season" | "mode" | "difficulty" | "match-select" | "session" | "results" | "live" | "lobby" | "rescout" | "rescout-done";

/** Accepts the join code with or without its "LB-" prefix, case-insensitively. */
function normalizeLobbyCode(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  return trimmed.startsWith("LB-") ? trimmed : `LB-${trimmed}`;
}

// useSearchParams (the re-scout link from Accuracy Verification, `?rescoutId=`) needs a Suspense boundary so the page can still be prerendered.
export default function PracticeScoutingPage() {
  return (
    <Suspense fallback={<div className="glass-card h-64 animate-pulse" />}>
      <PracticeScoutingContent />
    </Suspense>
  );
}

function PracticeScoutingContent() {
  const { user, profile, loading } = useAuth();
  const teamId = profile?.teamId ?? null;
  const { team } = useTeamDoc(teamId);
  const router = useRouter();

  const program = useProgram();
  const config = useProgramConfig();
  // A re-scout (T-042): Accuracy Verification links here with `?rescoutId=`. Only a program that has that page offers it; the request itself is read from Firestore.
  const rescoutId = useSearchParams().get("rescoutId");
  const rescoutOffered = rescoutId !== null && !config.unavailablePaths.includes(ACCURACY_VERIFICATION_PATH);
  // No team (memberships ON): solo practice on the shared official matches, private to the person. No live scouting, no lobbies, no team reads.
  const { personal } = usePersonalMode();
  const features = useProgramConfig().connection.features;
  // T-048: a guest account practices solo only (no live scouting, no lobbies) and types its own name first.
  const isGuest = profile?.primaryRole === "guest";
  const liveConnected = features.live && !personal && !isGuest;
  const lobbyConnected = features.lobby && !personal && !isGuest;
  // A program with its own session store: one game, solo practice only, no member-matching reads, a library without video entry yet.
  const ownStore = useProgramData()?.practice != null;
  const usePlaceholder = (team?.usePlaceholderVideo ?? false) || ownStore || personal;
  const forms = useForms();
  const seasonName = (id: string) => forms.seasonFor(id).name;
  const { session: pausedSession, loaded: pausedLoaded, error: pausedError } = useOwnPausedSession(teamId, user?.uid ?? null);
  const { sessions: liveSessions, loaded: liveSessionsLoaded } = useTeamLiveSessions(teamId);
  const myRecentLiveSessions = liveSessions
    .filter((s) => s.uid === user?.uid && s.status === "completed")
    .sort((a, b) => (b.finishedAt ?? "").localeCompare(a.finishedAt ?? ""))
    .slice(0, 5);

  const [step, setStep] = useState<Step>(rescoutOffered ? "rescout" : "season");
  const [seasonId, setSeasonId] = useState<string | null>(null);
  const [mode, setMode] = useState<SessionMode>(null);
  // "any" (a program whose matches can have no official score yet) lists every match; otherwise one difficulty.
  const [difficulty, setDifficulty] = useState<Difficulty | "any" | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<FirestoreFailure | null>(null);
  const [liveResumeTarget, setLiveResumeTarget] = useState<ResumePendingRobot | undefined>(undefined);
  const [liveViewResultsId, setLiveViewResultsId] = useState<string | undefined>(undefined);
  const [lobbyId, setLobbyId] = useState<string | undefined>(undefined);
  const [joinCode, setJoinCode] = useState("");
  const [guestNameText, setGuestNameText] = useState("");
  const [guestName, setGuestName] = useState<string | null>(null);

  const { lobbyId: myActiveLobbyId, loaded: lobbyLoaded } = useMyActiveLobbyId(user?.uid ?? null, teamId);
  const { loaded: presenceLoaded } = useTeamActiveLiveScouts(teamId);

  const { session: activeSession } = usePracticeSession(activeSessionId);
  const { matches: activeSeasonMatches } = useLibraryMatchesBySeason(activeSession?.seasonId ?? null);
  const activeLibraryMatch = useMemo(
    () => activeSeasonMatches.find((m) => m.id === activeSession?.libraryMatchId) ?? null,
    [activeSeasonMatches, activeSession]
  );

  // T-323: an unfinished robot kept on this device (the session screen saves it while scouting). Read again each time the person comes back to a step.
  const [localDraft, setLocalDraft] = useState<PracticeDraft | null>(null);
  const [draftGone, setDraftGone] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the draft lives in this browser's storage, read when the step changes
    setLocalDraft(user ? readDraft(program, user.uid) : null);
  }, [user, program, step]);
  const resumeDraft = async (draft: PracticeDraft) => {
    // One read: the session may have been finished or discarded since (on another device, or by an admin).
    const current = await getPracticeSession(draft.sessionId, program).catch(() => null);
    if (!draftStillOpen(draft, current)) {
      if (user) clearDraft(program, user.uid);
      setLocalDraft(null);
      setDraftGone(true);
      return;
    }
    setDraftGone(false);
    setSeasonId(draft.seasonId);
    setMode(draft.mode);
    setDifficulty((draft.difficulty ?? "any") as Difficulty | "any");
    setActiveSessionId(draft.sessionId);
    setStep("session");
  };
  const discardDraft = async (draft: PracticeDraft) => {
    if (user) clearDraft(program, user.uid);
    setLocalDraft(null);
    // Like a paused session's Discard: the session it belonged to is removed (best effort; one already finished is kept by the rules).
    await deletePracticeSession(draft.sessionId, program).catch(() => undefined);
  };

  const handleResume = (session: PracticeSession) => {
    setSeasonId(session.seasonId);
    setMode(session.mode);
    setDifficulty(session.difficulty ?? "any");
    setActiveSessionId(session.id);
    setStep("session");
  };

  // Re-scout (T-042): load the request once, then (when the library has the match) start a one-robot Trial session for exactly that robot.
  const { seasons: formSeasons, defaultSeasonId } = forms;
  const [rescoutTarget, setRescoutTarget] = useState<RescoutTarget | null>(null);
  // T-254: the re-scout's requests as the finished session wrote them, for the result shown at once.
  const [rescoutRows, setRescoutRows] = useState<Rescout[] | null>(null);
  const [rescoutProblem, setRescoutProblem] = useState<string | null>(null);
  const rescoutLoadedFor = useRef<string | null>(null);
  const rescoutStarted = useRef(false);
  const rescoutSeasonId = useMemo(() => {
    if (!rescoutTarget) return null;
    const ids = formSeasons.map((s) => s.id);
    const fallback = config.event.unspecifiedGameId && ids.includes(config.event.unspecifiedGameId) ? config.event.unspecifiedGameId : defaultSeasonId;
    return gameSeasonId(rescoutTarget.game, ids, fallback);
  }, [rescoutTarget, formSeasons, defaultSeasonId, config.event.unspecifiedGameId]);
  const { matches: rescoutMatches, loaded: rescoutMatchesLoaded, error: rescoutMatchesError } = useLibraryMatchesBySeason(rescoutSeasonId);

  useEffect(() => {
    if (!rescoutOffered || !rescoutId || !user || !teamId || rescoutLoadedFor.current === rescoutId) return;
    rescoutLoadedFor.current = rescoutId;
    const uid = user.uid;
    void (async () => {
      try {
        const result = rescoutTargetOf(await getRescout(program, rescoutId), { teamId, uid });
        if (result.ok) setRescoutTarget(result.target);
        else setRescoutProblem(RESCOUT_PROBLEM_TEXT[result.reason]);
      } catch (err) {
        setError(describeFirestoreError("Couldn't load that re-scout request.", err));
      }
    })();
  }, [rescoutOffered, rescoutId, user, teamId, program]);

  const claimAndStart = async (row: MatchRow) => {
    if (!seasonId || !mode || !difficulty) return;
    await beginSession(row, seasonId, mode, row.teams);
  };

  /** Claims a solo session on `row` and opens it. `robots` is the whole alliance, for a normal session and for a re-scout alike (T-042). */
  const beginSession = async (row: MatchRow, seasonId: string, mode: Exclude<SessionMode, null>, robots: number[]) => {
    if (claiming || !user || (!personal && (!teamId || !profile))) return;
    setClaiming(true);
    setError(null);
    try {
      const sessionId = await claimSessionId(teamId ?? "", user.uid, "solo", 5, program);
      await updatePracticeSession(sessionId, {
        // A guest's name is the one typed on this page, never the shared account's profile name.
        scoutName: isGuest ? (guestName ?? "Guest") : profile?.name || user.displayName || (user.email ?? "").split("@")[0] || "Scout",
        seasonId,
        mode,
        // the alliance's own difficulty (null when its match has no official score yet); the one chosen when a single difficulty was picked
        difficulty: row.difficulty,
        libraryMatchId: row.libraryMatchId,
        eventCode: row.eventCode,
        alliance: row.alliance,
        robots,
        completedRobots: [],
        entryIds: [],
        accuracy: null,
        scoutedTotal: null,
        penaltyPoints: null,
        officialScore: null,
        platform: detectPlatform(),
        flags: [],
        excluded: false,
        lobbyId: null,
        pairId: null,
        finishedAt: null,
      }, { match: { id: row.libraryMatchId, eventCode: row.eventCode, eventName: row.eventName ?? "", matchType: row.matchType, matchNumber: row.matchNumber, cs: row.cs } }, program);
      setActiveSessionId(sessionId);
      setStep("session");
    } catch (err) {
      setError(describeFirestoreError("Couldn't start that session.", err));
    } finally {
      setClaiming(false);
    }
  };

  const handleExitToMatchSelect = () => {
    setActiveSessionId(null);
    // A re-scout has no match list to return to: Change Match, Cancel and End Session go back to Accuracy Verification.
    if (rescoutTarget) {
      router.push(ACCURACY_VERIFICATION_PATH);
      return;
    }
    setStep("match-select");
  };

  const handlePaused = () => {
    setActiveSessionId(null);
    setStep("season");
  };

  const handleScoutAnother = () => {
    setActiveSessionId(null);
    setStep("match-select");
  };

  const handleBackToLanding = () => {
    setActiveSessionId(null);
    setSeasonId(null);
    setMode(null);
    setDifficulty(null);
    setStep("season");
  };

  // The re-scout's match and alliance in the library, and why it cannot start (derived, so there is nothing to set in an effect).
  const rescoutRow = useMemo(
    () => (rescoutTarget && rescoutMatchesLoaded && user ? findRescoutRow(buildMatchRows(rescoutMatches, [], user.uid, null), rescoutTarget) : null),
    [rescoutTarget, rescoutMatchesLoaded, rescoutMatches, user]
  );
  const rescoutUnavailable =
    rescoutTarget && rescoutMatchesLoaded && !rescoutMatchesError
      ? !rescoutRow
        ? "That match is not in the Match Library (an admin has to import it) or no longer lists that robot."
        : !rescoutRow.hasVideo && !usePlaceholder
          ? "That match has no video in the Match Library yet, so it cannot be re-scouted. Ask an admin to add one."
          : null
      : null;
  const rescoutShownProblem = rescoutProblem ?? rescoutUnavailable ?? (rescoutOffered && !loading && !teamId ? "A re-scout needs a team account." : null);
  // Runs every render and acts once (the ref): the request, the library and the person are all there.
  useEffect(() => {
    if (!rescoutTarget || !rescoutSeasonId || !rescoutRow || rescoutUnavailable || rescoutStarted.current) return;
    rescoutStarted.current = true;
    void beginSession(rescoutRow, rescoutSeasonId, "trial", rescoutRow.teams);
  });

  // Every source that can insert a panel above the Season picker (presence,
  // pending robots, "still in a lobby", recent live matches, the Resume
  // banner) must have answered before the landing renders — otherwise each
  // one popping in pushed the picker down (FIX1-1).
  if (loading || !pausedLoaded || !liveSessionsLoaded || !lobbyLoaded || !presenceLoaded) {
    return <div className="glass-card h-64 animate-pulse" />;
  }

  // A guest account types its name before anything else (required, empty at the start, never prefilled): one shared sign-in can serve many visitors.
  if (isGuest && guestName === null && step === "season") {
    const typed = cleanGuestName(guestNameText);
    return (
      <div className="flex flex-col gap-4 pb-4" data-testid="guest-name-gate">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Practice Scouting</h1>
          <p className="text-sm text-[var(--muted-foreground)]">Type your name so your practice scores are yours. Anyone who types the same name is counted as the same person.</p>
        </div>
        <GlassPanel className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-[var(--muted-foreground)]">
            Your name
            <Input value={guestNameText} maxLength={40} autoComplete="off" onChange={(e) => setGuestNameText(e.target.value)} className="w-64" data-testid="guest-name-input" />
          </label>
          <Button className="min-h-11" disabled={typed === ""} onClick={() => setGuestName(typed)} data-testid="guest-name-continue">
            Continue
          </Button>
        </GlassPanel>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 pb-4">
      {isGuest && guestName !== null && step === "season" && (
        <p className="text-xs text-[var(--muted-foreground)]" data-testid="guest-name-shown">
          Scouting as <span className="font-medium text-[var(--foreground)]">{guestName}</span>.{" "}
          <button type="button" className="underline" onClick={() => { setGuestName(null); setGuestNameText(""); }}>
            Not you?
          </button>
        </p>
      )}
      {step === "season" && (
        <>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Practice Scouting</h1>
            <p className="text-sm text-[var(--muted-foreground)]">
              Scout recorded matches solo, on your own time &mdash; Trial to practice, Competitive for the real pressure.
            </p>
            {personal && (
              <p role="note" className="mt-1 text-xs text-[var(--muted-foreground)]" data-testid="personal-practice-note">
                {PERSONAL_PRACTICE_TEXT.private}
              </p>
            )}
          </div>
          {/* A member who declined the offer (or came back to it) can share their earlier private practice from here. */}
          {!personal && <SharePracticePrompt auto={false} />}
          {ownStore && profile?.isAdmin && <UnreadableSessionsNotice teamId={teamId} />}
          {pausedError && <LoadError failure={pausedError} />}
          {liveConnected && (
            <PresencePanel
              teamId={teamId}
              onJoin={(target) => {
                setLiveResumeTarget(target);
                setStep("live");
              }}
            />
          )}
          {liveConnected && (
            <PendingRobotsList
              onStart={(target) => {
                setLiveResumeTarget(target);
                setStep("live");
              }}
            />
          )}
          {lobbyConnected && myActiveLobbyId && (
            <GlassPanel className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm">You&apos;re still in a Live Practice Lobby.</span>
              <Button
                size="sm"
                onClick={() => {
                  setLobbyId(myActiveLobbyId);
                  setStep("lobby");
                }}
              >
                Rejoin
              </Button>
            </GlassPanel>
          )}
          {lobbyConnected && (
          <GlassPanel className="flex flex-wrap items-center gap-3">
            <Input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="Join code (e.g. LB-7K3PQR)"
              className="max-w-xs"
            />
            <Button
              variant="glass"
              onClick={() => {
                if (!joinCode.trim()) return;
                setLobbyId(normalizeLobbyCode(joinCode));
                setStep("lobby");
              }}
            >
              Join Lobby
            </Button>
          </GlassPanel>
          )}
          {liveConnected && myRecentLiveSessions.length > 0 && (
            <GlassPanel className="flex flex-col gap-3">
              <h2 className="text-base font-semibold">Recent live matches</h2>
              <div className="flex flex-col gap-2">
                {myRecentLiveSessions.map((s) => (
                  <div key={s.id} className="glass-card flex flex-wrap items-center gap-3 p-3">
                    <Badge variant="glass" className="font-mono">
                      {s.matchType} {s.matchNumber}
                    </Badge>
                    <span className="text-sm text-[var(--muted-foreground)]">Team {s.robots[0]}</span>
                    <Badge variant={s.accuracy !== null ? "success" : "outline"} className="text-[10px]">
                      {s.accuracy !== null ? "Scored" : "Waiting for scores"}
                    </Badge>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="ml-auto"
                      onClick={() => {
                        setLiveViewResultsId(s.id);
                        setLiveResumeTarget(undefined);
                        setStep("live");
                      }}
                    >
                      View Results
                    </Button>
                  </div>
                ))}
              </div>
            </GlassPanel>
          )}
          {draftGone && (
            <p role="status" className="text-sm text-[var(--muted-foreground)]" data-testid="practice-draft-gone">
              That unfinished match was already finished or discarded, so there is nothing to resume.
            </p>
          )}
          {localDraft && localDraft.sessionId !== pausedSession?.id && (
            <DraftBanner draft={localDraft} onResume={() => resumeDraft(localDraft)} onDiscard={() => discardDraft(localDraft)} />
          )}
          {pausedSession ? (
            <>
              <ResumeBanner session={pausedSession} onResume={() => handleResume(pausedSession)} onDiscarded={() => {}} />
              <p className="text-sm text-[var(--muted-foreground)]">
                Finish or discard your paused session before starting a new one.
              </p>
            </>
          ) : (
            <SeasonSelect
              onSelect={(id) => {
                setSeasonId(id);
                setStep("mode");
              }}
            />
          )}
        </>
      )}

      {step === "mode" && seasonId && (
        <>
          <div className="flex items-center justify-between">
            <Button variant="ghost" className="gap-1.5" onClick={() => setStep("season")}>
              <ChevronLeft className="h-4 w-4" /> Back
            </Button>
            <ChipSummary seasonName={seasonName(seasonId)} />
          </div>
          <ModeSelect
            onSelect={(m) => {
              setMode(m);
              setStep("difficulty");
            }}
          />
        </>
      )}

      {step === "difficulty" && seasonId && mode && (
        <>
          <div className="flex items-center justify-between">
            <Button variant="ghost" className="gap-1.5" onClick={() => setStep("mode")}>
              <ChevronLeft className="h-4 w-4" /> Back
            </Button>
            <ChipSummary seasonName={seasonName(seasonId)} mode={mode} />
          </div>
          <DifficultySelect
            onSelect={(d) => {
              setDifficulty(d);
              setStep("match-select");
            }}
            onSelectAny={() => {
              setDifficulty("any");
              setStep("match-select");
            }}
            onSelectLive={
              liveConnected
                ? () => {
                    setLiveResumeTarget(undefined);
                    setLiveViewResultsId(undefined);
                    setStep("live");
                  }
                : undefined
            }
            onSelectLobby={
              lobbyConnected
                ? () => {
                    setLobbyId(undefined);
                    setStep("lobby");
                  }
                : undefined
            }
          />
        </>
      )}

      {step === "live" && (
        <LiveFlow
          onExit={() => {
            setLiveResumeTarget(undefined);
            setLiveViewResultsId(undefined);
            setStep("season");
          }}
          resumePendingRobot={liveResumeTarget}
          viewResultsSessionId={liveViewResultsId}
        />
      )}

      {step === "lobby" && (
        <LobbyFlow
          seasonId={seasonId}
          mode={mode}
          lobbyId={lobbyId}
          onExit={() => {
            setLobbyId(undefined);
            setJoinCode("");
            setStep("season");
          }}
        />
      )}

      {step === "match-select" && seasonId && difficulty && (
        <>
          {error && <LoadError failure={error} />}
          <MatchSelect seasonId={seasonId} difficulty={difficulty === "any" ? null : difficulty} onBack={() => setStep("difficulty")} onStart={claimAndStart} />
          {claiming && <p className="text-sm text-[var(--muted-foreground)]">Starting session&hellip;</p>}
        </>
      )}

      {step === "rescout" && (
        <GlassPanel className="flex flex-col gap-3">
          <h1 className="text-xl font-semibold tracking-tight">Re-scout</h1>
          {rescoutShownProblem || rescoutMatchesError || error ? (
            <>
              {rescoutShownProblem ? <p role="alert" className="text-sm">{rescoutShownProblem}</p> : <LoadError failure={(rescoutMatchesError ?? error)!} />}
              <div>
                <Link href={ACCURACY_VERIFICATION_PATH}>
                  <Button variant="glass" className="min-h-11">Back to Accuracy Verification</Button>
                </Link>
              </div>
            </>
          ) : (
            <p className="text-sm text-[var(--muted-foreground)]">Starting your re-scout&hellip;</p>
          )}
        </GlassPanel>
      )}

      {step === "rescout-done" && rescoutTarget && rescoutRows && <RescoutResult target={rescoutTarget} rows={rescoutRows} allianceSize={config.event.allianceSize} program={program} />}

      {step === "rescout-done" && !(rescoutTarget && rescoutRows) && (
        <GlassPanel className="flex flex-col gap-3" data-testid="rescout-done">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-300" aria-hidden />
            <h1 className="text-xl font-semibold tracking-tight">Re-scout submitted</h1>
          </div>
          <p className="text-sm text-[var(--muted-foreground)]">
            Your re-scout of the {rescoutTarget?.alliance === "blue" ? "blue" : "red"} alliance is saved. It was graded against the official alliance score and counts as a practice session in your practice accuracy. Accuracy Verification now shows the alliance&apos;s re-scout accuracy, its similarity check and a Compare link.
          </p>
          <div>
            <Link href={ACCURACY_VERIFICATION_PATH}>
              <Button className="min-h-11">Back to Accuracy Verification</Button>
            </Link>
          </div>
        </GlassPanel>
      )}

      {step === "session" &&
        (activeSession && activeLibraryMatch ? (
          <SessionScreen
            session={activeSession}
            libraryMatch={activeLibraryMatch}
            usePlaceholder={usePlaceholder}
            rescout={rescoutTarget ?? undefined}
            onExitToMatchSelect={handleExitToMatchSelect}
            onPaused={handlePaused}
            onCompleted={(rows) => {
              if (rescoutTarget) {
                setRescoutRows(rows ?? null);
                setStep("rescout-done");
              } else setStep("results");
            }}
          />
        ) : (
          <div className="glass-card h-64 animate-pulse" />
        ))}

      {step === "results" &&
        (activeSession && activeLibraryMatch ? (
          <ResultsScreen
            session={activeSession}
            libraryMatch={activeLibraryMatch}
            onScoutAnother={handleScoutAnother}
            onBackToPracticeScouting={handleBackToLanding}
          />
        ) : (
          <div className="glass-card h-64 animate-pulse" />
        ))}
    </div>
  );
}
