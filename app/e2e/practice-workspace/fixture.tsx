"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Send, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScoutForm, type ScoutFormHandle } from "@/components/scout/scout-form";
import { ScoutingWorkspace } from "@/components/practice/scouting-workspace";
import { VideoPlayer } from "@/components/video/video-player";
import type { VideoPlayerHandle } from "@/components/video/types";
import { SAMPLE_FORM } from "@/lib/forms/test-fixtures";
import type { Form, StickyNote } from "@/lib/forms/types";
import { joinNotes } from "@/lib/forms/values";
import { calculateScore } from "@/lib/forms/scoring";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { OurTeamContext, ourTeamFrom } from "@/lib/our-team";

declare global {
  interface Window {
    /** What the fixture "saved": one entry per robot, with the comments it was submitted with. */
    __submitted?: { team: number; comments: string; autoLeave: boolean }[];
  }
}

const ROBOTS = [1234, 5678];

// SAMPLE_FORM with its first two objectives split between two roles (T-063): enough for the alliance-role note to show.
const ROLE_FORM: Form = (() => {
  let n = 0;
  return {
    ...SAMPLE_FORM,
    sections: SAMPLE_FORM.sections.map((section) => ({
      ...section,
      fields: section.fields.map((f) => (n < 2 && (f.type === "toggle" || f.type === "counter") ? { ...f, allianceRole: ["garden", "hive"][n++] } : f)),
    })),
  };
})();

function Fixture() {
  const mode = useSearchParams().get("mode") === "competitive" ? "competitive" : "trial";
  const novideo = useSearchParams().get("novideo") === "1";
  const shell = useSearchParams().get("shell") === "1";
  // `?role=1` (T-063): the form splits two objectives between the alliance's scouts, so the "You are scouting: ..." note shows.
  const withRole = useSearchParams().get("role") === "1";
  const schema = withRole ? ROLE_FORM : SAMPLE_FORM;
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [robot, setRobot] = useState(0);
  const [notes, setNotes] = useState<StickyNote[]>([]);
  const [done, setDone] = useState(false);
  const [saved] = useState<NonNullable<Window["__submitted"]>>(() => []);
  const form = useRef<ScoutFormHandle>(null);
  const video = useRef<VideoPlayerHandle>(null);

  useEffect(() => {
    window.__submitted = saved;
  }, [saved]);

  const next = () => {
    const handle = form.current;
    if (!handle || !handle.validate()) return;
    const v = handle.getValues();
    void calculateScore(SAMPLE_FORM, v.values);
    saved.push({ team: ROBOTS[robot], comments: String(v.values.comments ?? ""), autoLeave: v.values.autoLeave === true });
    if (robot === ROBOTS.length - 1) return setDone(true);
    setRobot((r) => r + 1);
    setNotes([]);
  };

  const workspace = (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Badge variant="glass">Fixture</Badge>
        <Badge variant="outline">{mode}</Badge>
        <Badge variant="outline" data-testid="robot-badge">
          Robot {robot + 1} of {ROBOTS.length}
        </Badge>
        {done && <span data-testid="done">Session finished</span>}
      </div>
      <ScoutingWorkspace
        video={novideo ? null : <VideoPlayer ref={video} fill video={null} usePlaceholder lockPause={mode === "competitive"} />}
        videoNote={mode === "competitive" ? "Competitive: video can't be paused." : null}
        form={
          <ScoutForm
            key={robot}
            ref={form}
            schema={schema}
            allianceRole={withRole ? "garden" : undefined}
            mode="practice"
            layout="side-panel"
            hideMatchPicker
            showSubmitButton={false}
            lockedFields={["teamNumber"]}
            prefill={{ teamNumber: ROBOTS[robot], scoutName: "Fixture Scout" }}
            commentsMode="popout"
            comments={joinNotes(notes)}
            onCommentsChange={() => undefined}
          />
        }
        comments={{ notes, onChange: setNotes, label: `Robot ${robot + 1}: #${ROBOTS[robot]}` }}
        actions={
          <>
            <Button variant="ghost" className="gap-1.5 text-red-300">
              <X className="h-4 w-4" /> Cancel
            </Button>
            <Button size="lg" className="gap-2" onClick={next} data-testid="next-robot">
              <Send className="h-4 w-4" /> {robot === ROBOTS.length - 1 ? "Finish Session" : `Next Robot (${robot + 1}/${ROBOTS.length})`}
            </Button>
          </>
        }
      />
      {/* page content below the workspace: it must stay out of reach (the page doesn't scroll while the workspace is open) */}
      <footer className="mt-10 h-[600px] text-sm text-[var(--muted-foreground)]">Footer that is never reached</footer>
    </>
  );

  // `?shell=1` (T-064): the workspace inside the real app shell (the sidebar and top bar, laid out as in app/(app)/[program]/layout.tsx), so a test can collapse the sidebar.
  if (!shell) return <div className="mx-auto w-full max-w-[1600px] px-3 pb-6 pt-4 lg:px-6">{workspace}</div>;
  return (
    <OurTeamContext.Provider value={ourTeamFrom({ teamName: "Test Robotics", teamNumber: "2403" })}>
      <div className="mx-auto flex w-full max-w-[1600px] gap-4 px-3 pb-6 pt-4 lg:px-6">
        <Sidebar mobileOpen={mobileNavOpen} onClose={() => setMobileNavOpen(false)} connection={null} />
        <div className="min-w-0 flex-1">
          <Topbar onMenuClick={() => setMobileNavOpen(true)} connection={null} />
          <main className="min-w-0">{workspace}</main>
        </div>
      </div>
    </OurTeamContext.Provider>
  );
}

export function WorkspaceFixture() {
  return (
    <Suspense fallback={null}>
      <Fixture />
    </Suspense>
  );
}
