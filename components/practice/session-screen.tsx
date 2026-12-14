"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Info, Play, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { ScoutForm, type ScoutFormHandle, type ScoutFormValues } from "@/components/scout/scout-form";
import { allianceRoleFor } from "@/lib/forms/alliance-role";
import { VideoPlayer } from "@/components/video/video-player";
import { clipProgress, windowStart } from "@/lib/library/video-window";
import { MOCK_VIDEO_DURATION_SEC } from "@/components/video/mock-video-player";
import type { VideoPlayerHandle } from "@/components/video/types";
import { BreakMenu } from "@/components/practice/break-menu";
import { ScoutingWorkspace } from "@/components/practice/scouting-workspace";
import { ChipSummary } from "@/components/practice/chip-summary";
import { springSnappy } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { MATCH_TYPE_PREFIX } from "@/lib/analytics/game-schema";
import { useForms } from "@/lib/forms/forms-context";
import { useProgram } from "@/lib/program/context";
import { clearDraft, draftFor, readDraft, writeDraft } from "@/lib/practice-draft";
import { useProgramData } from "@/lib/program/data";
import { formWithRoles } from "@/lib/forms/alliance-role";
import { practiceOutcome } from "@/lib/practice-outcome";
import { rescoutAllianceWrites, rescoutRowsAfterFinish, type RescoutTarget } from "@/lib/analytics/rescout-flow";
import type { Rescout } from "@/lib/analytics/rescouts";
import { submitRescoutAlliance } from "@/lib/analytics/use-accuracy-rescouts";
import { evaluatePracticeSessionFlags, type PendingSessionFlag } from "@/lib/practice-flags";
import { calculateScore, type ScoreResult } from "@/lib/forms/scoring";
import { useLockedForm } from "@/lib/forms/forms-context";
import {
  deletePracticeSession,
  hasCompletedAttemptBefore,
  updatePracticeSession,
  type PracticeSession,
} from "@/lib/practice-sessions";
import { entryPayloadFor, getEntriesForSession, saveEntry } from "@/lib/scout-entries";
import type { StickyNote } from "@/lib/forms/types";
import { joinNotes } from "@/lib/forms/values";
import { notesForSave } from "@/lib/sticky-notes";
import type { LibraryMatch } from "@/lib/match-library";
import { LoadError } from "@/components/practice/load-error";
import { describeFirestoreError, type FirestoreFailure } from "@/lib/firestore-errors";

type PendingRobot = { teamNumber: number; values: ScoutFormValues; score: ScoreResult; stickyNotes: StickyNote[] };

export function SessionScreen({
  session,
  libraryMatch,
  usePlaceholder,
  onExitToMatchSelect,
  onPaused,
  onCompleted,
  rescout,
}: {
  session: PracticeSession;
  libraryMatch: LibraryMatch;
  usePlaceholder: boolean;
  /** A re-scout of one robot for Accuracy Verification (T-042): finishing writes the result back onto the request and records no accuracy or flags. */
  rescout?: RescoutTarget;
  /** Change Match, Cancel, and End Session all land here — none of them save anything. */
  onExitToMatchSelect: () => void;
  onPaused: () => void;
  /** `rescoutRows`: a re-scout's requests as just written (T-254), so the finish screen can show its result without reading them back. */
  onCompleted: (rescoutRows?: Rescout[]) => void;
}) {
  // T-323: an unfinished robot kept on this device (answers, comment notes, video time) from an earlier visit; restored once, for that robot only.
  const draftProgram = useProgram();
  const [restoredDraft] = useState(() =>
    rescout ? null : draftFor(readDraft(draftProgram, session.uid), { id: session.id, robotIndex: session.completedRobots.length, teamNumber: session.robots[session.completedRobots.length] })
  );
  const [robotIndex, setRobotIndex] = useState(session.completedRobots.length);
  const [readyOverlay, setReadyOverlay] = useState(true);
  const [videoEnded, setVideoEnded] = useState(false);
  // The comments drawer's text for the robot being scouted: it is the form's `comments` value (ScoutForm commentsMode="popout"), cleared for each robot.
  // P28: the drawer's sticky notes for the robot being scouted (its `comments` text is derived from them); cleared for each robot.
  const [notes, setNotes] = useState<StickyNote[]>(() => restoredDraft?.notes ?? []);
  const [breakMenuOpen, setBreakMenuOpen] = useState(false);
  const [pendingRobot, setPendingRobot] = useState<PendingRobot | null>(null);
  const [changeMatchConfirmOpen, setChangeMatchConfirmOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);
  const [validationError, setValidationError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<FirestoreFailure | null>(null);

  const scoutFormRef = useRef<ScoutFormHandle>(null);
  // The latest notes for the draft saver (it runs outside render).
  const notesRef = useRef(notes);
  useEffect(() => {
    notesRef.current = notes;
  }, [notes]);
  const videoRef = useRef<VideoPlayerHandle>(null);

  const program = useProgram();
  const forms = useForms();
  const seasonName = forms.seasonFor(session.seasonId).name;
  // The season's form, fixed for this session so every robot is scouted with the same version. A saved form override from before the alliance roles existed
  // has no role block, so both robots would record every objective and the alliance would double count: the program's built-in form is used for the session then.
  const lockedForm = useLockedForm(session.seasonId);
  const form = formWithRoles(lockedForm, useProgramData()?.games.builtinForms[forms.seasonFor(session.seasonId).formId]);
  const teamNumber = session.robots[robotIndex];
  const isLastRobot = robotIndex === session.robots.length - 1;

  const handleStart = () => {
    setReadyOverlay(false);
    // T-323: a restored robot starts where the scout left the video.
    if (restoredDraft && restoredDraft.robotIndex === robotIndex && restoredDraft.videoTime > 0) videoRef.current?.seek(restoredDraft.videoTime);
    videoRef.current?.play();
  };

  // T-323: while a robot is scouted, keep it on this device every few seconds and when the page is hidden or left, so leaving mid-match loses nothing.
  // An explicit Next, Finish, Pause, Cancel or Change Match sets `leaving` and clears the draft, so nothing is kept after it.
  const leaving = useRef(false);
  const forgetDraft = () => {
    leaving.current = true;
    clearDraft(program, session.uid);
  };
  useEffect(() => {
    if (readyOverlay || breakMenuOpen || rescout || (session.mode !== "trial" && session.mode !== "competitive")) return;
    const mode = session.mode;
    leaving.current = false;
    const save = () => {
      const handle = scoutFormRef.current;
      if (leaving.current || !handle) return;
      writeDraft(program, session.uid, {
        sessionId: session.id,
        seasonId: session.seasonId,
        mode,
        difficulty: session.difficulty ?? null,
        robotIndex,
        robotCount: session.robots.length,
        teamNumber,
        values: handle.getValues().values,
        notes: notesRef.current,
        videoTime: videoRef.current?.getCurrentTime() ?? 0,
        savedAt: new Date().toISOString(),
      });
    };
    const timer = setInterval(save, 3000);
    const onHidden = () => {
      if (document.visibilityState === "hidden") save();
    };
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", save);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", save);
      save();
    };
  }, [readyOverlay, breakMenuOpen, rescout, program, session.uid, session.id, session.seasonId, session.mode, session.difficulty, session.robots.length, robotIndex, teamNumber]);

  // How far through the clip playback is, or null when that can't be known (no end time and the player hasn't reported a
  // length) — the "Finished Early" flag skips itself on null (FIX3). Without a library video it's the 2:30 placeholder.
  const videoProgressNow = (): number | null =>
    clipProgress(videoRef.current?.getCurrentTime() ?? 0, libraryMatch.video, videoRef.current?.getDuration() ?? (libraryMatch.video ? null : MOCK_VIDEO_DURATION_SEC));

  const saveRobotEntry = async (robot: PendingRobot) => {
    await saveEntry(session.teamId, session.uid, {
      scoutName: session.scoutName,
      eventCode: session.eventCode!,
      matchType: libraryMatch.matchType,
      matchNumber: libraryMatch.matchNumber,
      teamNumber: robot.teamNumber,
      ...entryPayloadFor(form, robot.values.values, robot.score, { stickyNotes: robot.stickyNotes }),
      source: "practice",
      mode: session.mode,
      sessionId: session.id,
      libraryMatchId: session.libraryMatchId!,
    }, program);
  };

  const handleNextOrFinish = async () => {
    const handle = scoutFormRef.current;
    if (!handle || !handle.validate()) {
      setValidationError(true);
      return;
    }
    setValidationError(false);
    const values = handle.getValues();
    const score = calculateScore(form, values.values);
    const robot: PendingRobot = { teamNumber, values, score, stickyNotes: notesForSave(notes) };

    if (!isLastRobot) {
      setPendingRobot(robot);
      setBreakMenuOpen(true);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await saveRobotEntry(robot);
      const entries = await getEntriesForSession(session.teamId, session.id, program);
      // One entry per scouted robot (the alliance size: 3 for one program, 2 for the other); every one must be there to score the alliance.
      const allianceEntries = entries.slice(0, session.robots.length);
      if (allianceEntries.length < session.robots.length) throw new Error("Couldn't find every robot's entries.");

      const alliance = session.alliance!;
      const officialAlliance = libraryMatch.alliances[alliance];

      // A form with scoring off has nothing to compare to the official score: accuracy is "n/a" (null), never an error (P21). An alliance with no official
      // score yet keeps the robots' total and has no accuracy (never a 0).
      const { accuracy, scoutedTotal, officialScore, penaltyPoints } = practiceOutcome({
        robotScores: allianceEntries.map((e) => e.score.total),
        official: officialAlliance,
        scoringEnabled: form.scoringEnabled,
      });
      // A re-scout (T-042) is the whole alliance, graded exactly like any practice session (above and below), and it also submits the alliance's re-scout requests.
      // That write comes first and is all or nothing, so a failed write leaves the session open and the scout can finish again.
      let rescoutRows: Rescout[] | null = null;
      if (rescout) {
        const writes = rescoutAllianceWrites({
          target: rescout,
          teams: session.robots,
          robotScores: new Map(allianceEntries.map((e) => [e.teamNumber, e.score.total])),
          officialScore,
          penaltyPoints: officialScore === null ? null : penaltyPoints,
          sessionId: session.id,
          scoringEnabled: form.scoringEnabled,
          now: new Date().getTime(),
        });
        await submitRescoutAlliance(program, rescout.id, writes.anchor, writes.others);
        rescoutRows = rescoutRowsAfterFinish(rescout, writes);
      }
      const priorCompletedAttempt = await hasCompletedAttemptBefore(
        session.teamId,
        session.uid,
        session.libraryMatchId!,
        alliance,
        program
      );
      const flags: PendingSessionFlag[] = evaluatePracticeSessionFlags({
        entries: allianceEntries,
        mode: session.mode,
        videoProgressAtFinish: videoEnded ? 1 : videoProgressNow(),
        priorCompletedAttempt,
      });

      await updatePracticeSession(session.id, {
        status: "completed",
        completedRobots: session.robots,
        entryIds: entries.map((e) => e.id),
        accuracy,
        scoutedTotal,
        penaltyPoints: officialScore === null ? null : penaltyPoints,
        officialScore,
        flags: flags.map((f) => ({ ...f, dismissed: false })),
        finishedAt: new Date().toISOString(),
      }, undefined, program);
      forgetDraft();
      onCompleted(rescoutRows ?? undefined);
    } catch (err) {
      setError(describeFirestoreError("Couldn't finish the session.", err));
    } finally {
      setSaving(false);
    }
  };

  const handleContinue = async () => {
    if (!pendingRobot) return;
    forgetDraft();
    setSaving(true);
    setError(null);
    try {
      await saveRobotEntry(pendingRobot);
      await updatePracticeSession(session.id, { completedRobots: [...session.completedRobots, pendingRobot.teamNumber] }, undefined, program);
      setBreakMenuOpen(false);
      setPendingRobot(null);
      setRobotIndex((i) => i + 1);
      setNotes([]);
      setReadyOverlay(true);
      setVideoEnded(false);
      // T-316: held paused behind the ready screen (a plain seek let YouTube resume playback there).
      videoRef.current?.reset(windowStart(libraryMatch.video));
    } catch (err) {
      setError(describeFirestoreError("Couldn't save that robot's entry.", err));
    } finally {
      setSaving(false);
    }
  };

  const handlePause = async () => {
    if (!pendingRobot) return;
    forgetDraft();
    setSaving(true);
    setError(null);
    try {
      await saveRobotEntry(pendingRobot);
      await updatePracticeSession(session.id, {
        status: "paused",
        completedRobots: [...session.completedRobots, pendingRobot.teamNumber],
      }, undefined, program);
      onPaused();
    } catch (err) {
      setError(describeFirestoreError("Couldn't pause the session.", err));
      setSaving(false);
    }
  };

  const handleEndOrCancel = async () => {
    forgetDraft();
    await deletePracticeSession(session.id, program);
    onExitToMatchSelect();
  };

  const alliance = session.alliance;
  const allianceTextClass = alliance === "red" ? "text-red-300" : "text-blue-300";

  return (
    <div className="flex flex-col gap-2">
      {/* T-313: on a phone this is one short line (match, alliance, robot); the breadcrumb, session code and Change Match sit behind the info button. */}
      <div className="flex flex-wrap items-center justify-between gap-3 max-sm:flex-nowrap max-sm:gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:flex-nowrap">
          <ChipSummary seasonName={seasonName} mode={session.mode} difficulty={session.difficulty} className="max-sm:hidden" />
          <Badge variant="glass" className="font-mono">
            {MATCH_TYPE_PREFIX[libraryMatch.matchType]}
            {libraryMatch.matchNumber}
          </Badge>
          <span className={cn("text-xs font-semibold uppercase tracking-wide", allianceTextClass)}>{alliance}</span>
          <Badge variant="outline" className="whitespace-nowrap text-[10px]">
            Robot {robotIndex + 1}<span className="max-sm:hidden">&nbsp;of&nbsp;</span><span className="sm:hidden">/</span>{session.robots.length}
          </Badge>
          <span className="font-mono text-[11px] text-[var(--muted-foreground)] max-sm:hidden">{session.id}</span>
        </div>
        <Button variant="ghost" size="sm" className="max-sm:hidden" onClick={() => setChangeMatchConfirmOpen(true)}>
          Change Match
        </Button>
        <button
          type="button"
          data-testid="practice-info-toggle"
          aria-expanded={infoOpen}
          aria-controls="practice-info-details"
          aria-label={infoOpen ? "Hide session details" : "Session details"}
          onClick={() => setInfoOpen((v) => !v)}
          className={cn("relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--muted-foreground)] after:absolute after:-inset-1.5 hover:bg-white/10 hover:text-[var(--foreground)] sm:hidden", infoOpen && "bg-white/10 text-[var(--foreground)]")}
        >
          <Info className="h-4 w-4" />
        </button>
      </div>
      {infoOpen && (
        <div id="practice-info-details" data-testid="practice-info-details" className="flex flex-wrap items-center justify-between gap-2 sm:hidden">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <ChipSummary seasonName={seasonName} mode={session.mode} difficulty={session.difficulty} />
            <span className="font-mono text-[11px] text-[var(--muted-foreground)]">{session.id}</span>
          </div>
          <Button variant="ghost" size="sm" onClick={() => setChangeMatchConfirmOpen(true)}>
            Change Match
          </Button>
        </div>
      )}

      <ScoutingWorkspace
        formKey={robotIndex}
        video={
          <div className="relative h-full w-full">
            <VideoPlayer ref={videoRef} fill video={libraryMatch.video} usePlaceholder={usePlaceholder} lockPause={session.mode === "competitive"} onEnded={() => setVideoEnded(true)} />
            <AnimatePresence>
              {readyOverlay && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={springSnappy} className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-black/70 scrim-blur">
                  <p className="text-sm font-medium text-white">{robotIndex === 0 ? "Ready to scout?" : `Ready for Team ${teamNumber}?`}</p>
                  <Button size="lg" className="gap-2" onClick={handleStart}>
                    <Play className="h-4 w-4" /> Start
                  </Button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        }
        videoNote={
          videoEnded && !readyOverlay ? (
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Match ended: finish whenever you&apos;re ready.
            </span>
          ) : session.mode === "competitive" ? (
            "Competitive: video can't be paused."
          ) : null
        }
        form={
          <ScoutForm
            key={`${robotIndex}-${form.id}@${form.version}`}
            schema={form}
            ref={scoutFormRef}
            mode="practice"
            layout="side-panel"
            hideMatchPicker
            showSubmitButton={false}
            lockedFields={["teamNumber"]}
            prefill={{ teamNumber, scoutName: session.scoutName, ...(restoredDraft && restoredDraft.robotIndex === robotIndex ? { values: restoredDraft.values } : {}) }}
            // one session, two robots: the same seeded rule gives each robot an opposite role
            allianceRole={allianceRoleFor(form, { eventKey: session.libraryMatchId ?? "", matchType: session.matchType ?? "", matchNumber: session.matchNumber ?? 0, alliance: session.alliance, sessionId: session.id, teams: session.robots, teamNumber })}
            commentsMode="popout"
            comments={joinNotes(notes)}
            onCommentsChange={() => undefined}
          />
        }
        comments={{ notes, onChange: setNotes, label: `Robot ${robotIndex + 1}: #${teamNumber}` }}
        notice={
          <>
            {validationError && <p className="mt-2 text-sm font-medium text-red-300">Fill in the form before continuing.</p>}
            {error && <LoadError failure={error} />}
          </>
        }
        actions={
          <>
            {/* T-313: on a phone Cancel is the ✕ alone (its name stays "Cancel") and the main button drops "Robot" / "Session". */}
            <Button variant="ghost" className="gap-1.5 text-red-300 @max-[519px]:w-11 @max-[519px]:px-0!" onClick={() => setCancelConfirmOpen(true)}>
              <X className="h-4 w-4" /> <span className="@max-[519px]:sr-only">Cancel</span>
            </Button>
            <Button size="lg" className="gap-2" onClick={handleNextOrFinish} disabled={saving} data-testid="practice-submit">
              <Send className="h-4 w-4" />
              {saving ? (
                "Saving…"
              ) : isLastRobot ? (
                <span>
                  Finish<span className="@max-[519px]:hidden"> Session</span>
                </span>
              ) : (
                <span>
                  Next<span className="@max-[519px]:hidden"> Robot</span> ({robotIndex + 1}/{session.robots.length})
                </span>
              )}
            </Button>
          </>
        }
      />

      <BreakMenu
        open={breakMenuOpen}
        completedTeamNumber={teamNumber}
        nextTeamNumber={session.robots[robotIndex + 1] ?? 0}
        saving={saving}
        onContinue={handleContinue}
        onPause={handlePause}
        onEnd={handleEndOrCancel}
      />

      <Dialog open={changeMatchConfirmOpen} onOpenChange={setChangeMatchConfirmOpen}>
        <DialogContent>
          <DialogTitle>Change match?</DialogTitle>
          <DialogDescription>Progress on this match will be discarded.</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setChangeMatchConfirmOpen(false)}>
              Keep going
            </Button>
            <Button variant="danger" onClick={handleEndOrCancel}>
              Discard &amp; change match
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={cancelConfirmOpen} onOpenChange={setCancelConfirmOpen}>
        <DialogContent>
          <DialogTitle>Cancel this session?</DialogTitle>
          <DialogDescription>Nothing will be saved. This can&apos;t be undone.</DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setCancelConfirmOpen(false)}>
              Keep going
            </Button>
            <Button variant="danger" onClick={handleEndOrCancel}>
              Cancel session
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
