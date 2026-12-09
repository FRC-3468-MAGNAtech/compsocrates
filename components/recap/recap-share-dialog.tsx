"use client";

import { useEffect, useMemo, useState } from "react";
import { Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { ProgramId } from "@/config/programs/types";
import { ApiError } from "@/lib/api-client";
import { personName } from "@/lib/people/display-name";
import type { RecapListItem } from "@/lib/recap/plan";
import { markShared, recapShareApi, shareLink, type MyShare, type ShareSettings } from "@/lib/recap/share-client";
import { useTeamMembers, type TeamMember } from "@/lib/team-members";

export const SHARE_TEXT = {
  open: "Share",
  title: "Share your recap",
  intro: "Teammates you choose see a copy of this recap, updated when you open it (at most every 30 minutes). They can't share it on.",
  parts: "What to share",
  people: "Teammates",
  filter: "Find a teammate",
  noTeammates: "No teammates to choose yet.",
  link: "Anyone on your team with the link",
  linkHint: "The link opens only for signed-in members of your team.",
  copy: "Copy link",
  copied: "Copied",
  newLink: "New link",
  newLinkHint: "The old link stops working at once.",
  save: "Save",
  saved: "Saved.",
  stop: "Stop sharing",
  stopped: "Sharing stopped.",
  close: "Close",
  loading: "Loading…",
} as const;

function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return "Something went wrong. Try again.";
}

/** The dialog body as plain props (tests render this directly). `members` is the team's roster; the caller is left out. */
export function RecapShareForm({
  recap,
  selfUid,
  members,
  share,
  busy,
  message,
  origin,
  program,
  onSave,
  onNewLink,
  onStop,
}: {
  recap: Pick<RecapListItem, "gameId" | "name" | "parts">;
  selfUid: string;
  members: readonly TeamMember[];
  share: MyShare | null;
  busy: boolean;
  message: string | null;
  origin: string;
  program: ProgramId;
  onSave: (settings: ShareSettings) => void;
  onNewLink: () => void;
  onStop: () => void;
}) {
  const [excluded, setExcluded] = useState<string[]>(share?.excluded ?? []);
  const [people, setPeople] = useState<string[]>(share?.sharedWithUids ?? []);
  const [linkEnabled, setLinkEnabled] = useState(share?.linkEnabled ?? false);
  const [filter, setFilter] = useState("");
  const [copied, setCopied] = useState(false);
  const teammates = useMemo(
    () =>
      members
        .filter((m) => m.uid !== selfUid)
        .map((m) => ({ uid: m.uid, name: personName(m.uid, members) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [members, selfUid],
  );
  const shown = filter.trim() === "" ? teammates : teammates.filter((t) => t.name.toLowerCase().includes(filter.trim().toLowerCase()));
  const toggle = (list: string[], id: string, on: boolean) => (on ? [...new Set([...list, id])] : list.filter((x) => x !== id));
  const nothing = recap.parts.every((p) => excluded.includes(p.id)) || (people.length === 0 && !linkEnabled);
  const link = share?.linkEnabled && share.linkToken ? shareLink(origin, program, share.id, share.linkToken) : null;

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col gap-5" data-testid="recap-share-form">
      <p className="text-sm text-[var(--muted-foreground)]">{SHARE_TEXT.intro}</p>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{SHARE_TEXT.parts}</legend>
        {recap.parts.map((p) => (
          <label key={p.id} className="flex min-h-11 items-center gap-3 text-sm">
            <Checkbox checked={!excluded.includes(p.id)} onCheckedChange={(v) => setExcluded((x) => toggle(x, p.id, v !== true))} aria-label={p.title} />
            {p.title}
          </label>
        ))}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{SHARE_TEXT.people}</legend>
        {teammates.length > 8 && <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={SHARE_TEXT.filter} aria-label={SHARE_TEXT.filter} />}
        {teammates.length === 0 ? (
          <p className="text-sm text-[var(--muted-foreground)]">{SHARE_TEXT.noTeammates}</p>
        ) : (
          <div className="flex max-h-56 flex-col gap-1 overflow-y-auto">
            {shown.map((t) => (
              <label key={t.uid} className="flex min-h-11 items-center gap-3 text-sm">
                <Checkbox checked={people.includes(t.uid)} onCheckedChange={(v) => setPeople((x) => toggle(x, t.uid, v === true))} aria-label={t.name} />
                {t.name}
              </label>
            ))}
          </div>
        )}
      </fieldset>

      <div className="flex flex-col gap-2">
        <label className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium">
          {SHARE_TEXT.link}
          <Switch checked={linkEnabled} onCheckedChange={setLinkEnabled} aria-label={SHARE_TEXT.link} />
        </label>
        <p className="text-xs text-[var(--muted-foreground)]">{SHARE_TEXT.linkHint}</p>
        {link && (
          <div className="flex flex-wrap items-center gap-2">
            <Input readOnly value={link} aria-label="Share link" className="min-w-0 flex-1" data-testid="recap-share-link" />
            <Button type="button" variant="outline" onClick={() => void copy()}>
              {copied ? SHARE_TEXT.copied : SHARE_TEXT.copy}
            </Button>
            <Button type="button" variant="outline" onClick={onNewLink} disabled={busy} title={SHARE_TEXT.newLinkHint}>
              {SHARE_TEXT.newLink}
            </Button>
          </div>
        )}
      </div>

      {message && (
        <p role="status" className="text-sm" data-testid="recap-share-message">
          {message}
        </p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {share && (
          <Button type="button" variant="outline" onClick={onStop} disabled={busy}>
            {SHARE_TEXT.stop}
          </Button>
        )}
        <Button type="button" onClick={() => onSave({ excluded, sharedWithUids: people, linkEnabled })} disabled={busy || nothing}>
          {SHARE_TEXT.save}
        </Button>
      </div>
    </div>
  );
}

/** The connected dialog. The roster and the share are read only while it is open. */
function ShareDialogBody({ program, teamId, selfUid, recap }: { program: ProgramId; teamId: string; selfUid: string; recap: Pick<RecapListItem, "gameId" | "name" | "parts"> }) {
  const { members, loaded } = useTeamMembers(teamId);
  const [share, setShare] = useState<MyShare | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // A new form after every server answer, so its fields start from what was saved.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    recapShareApi
      .get(program, teamId, recap.gameId)
      .then((s) => !cancelled && setShare(s))
      .catch((err: unknown) => {
        if (cancelled) return;
        setShare(null);
        setMessage(errorText(err));
      });
    return () => {
      cancelled = true;
    };
  }, [program, teamId, recap.gameId]);

  const run = async (work: () => Promise<MyShare | null>, done: string | null) => {
    setBusy(true);
    setMessage(null);
    try {
      const next = await work();
      setShare(next);
      markShared(program, teamId, recap.gameId, next !== null);
      setVersion((v) => v + 1);
      setMessage(done);
    } catch (err) {
      setMessage(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (share === undefined || !loaded) return <p className="text-sm text-[var(--muted-foreground)]">{SHARE_TEXT.loading}</p>;
  return (
    <RecapShareForm
      key={version}
      recap={recap}
      selfUid={selfUid}
      members={members}
      share={share}
      busy={busy}
      message={message}
      origin={typeof window === "undefined" ? "" : window.location.origin}
      program={program}
      onSave={(settings) => void run(() => recapShareApi.save(program, teamId, recap, settings), SHARE_TEXT.saved)}
      onNewLink={() => void run(() => recapShareApi.newLink(program, teamId, recap.gameId), null)}
      onStop={() =>
        void run(async () => {
          await recapShareApi.stop(program, teamId, recap.gameId);
          return null;
        }, SHARE_TEXT.stopped)
      }
    />
  );
}

export function RecapShareButton(props: { program: ProgramId; teamId: string; selfUid: string; recap: Pick<RecapListItem, "gameId" | "name" | "parts"> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" onClick={() => setOpen(true)} data-testid="recap-share-open">
        <Share2 className="h-4 w-4" aria-hidden />
        {SHARE_TEXT.open}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="glass-overlay w-[min(94vw,520px)] max-h-[90dvh] overflow-y-auto">
          <DialogTitle>{SHARE_TEXT.title}</DialogTitle>
          <DialogDescription className="sr-only">{SHARE_TEXT.intro}</DialogDescription>
          {open && <ShareDialogBody {...props} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
