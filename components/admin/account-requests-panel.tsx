"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Input, Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ApiError } from "@/lib/api-client";
import { useAuth } from "@/lib/auth";
import { DELETE_CONFIRMATION_WORD } from "@/lib/deletion/constants";
import { accountRequestsApi, type AccountRequestRow, type RelinkRequestRow } from "@/lib/deletion/client";
import { ACCOUNT_REQUESTS_TEXT as T, friendlyDeletionError } from "@/lib/deletion/strings";
import { personName, shownName } from "@/lib/people/display-name";
import { useProgram } from "@/lib/program/context";
import { useTeamMembers, type TeamMember } from "@/lib/team-members";

type Note = { kind: "ok" | "error"; text: string } | null;

const errorText = (err: unknown, fallback: string) => (err instanceof ApiError ? friendlyDeletionError(err.code, err.message) : err instanceof Error ? err.message : fallback);

/** The members an admin may delete here: not the admin, not an admin or the owner (the server checks the same). */
export function deletableMembers(members: readonly TeamMember[], selfUid: string | null | undefined): TeamMember[] {
  return members.filter((m) => m.uid !== selfUid && !m.isAdmin && !m.isOwner).sort((a, b) => a.name.localeCompare(b.name));
}

/** The list of waiting requests, drawn from props so a test can render it. */
export function AccountRequestsList(props: {
  rows: readonly AccountRequestRow[];
  members: readonly { uid: string; name: string }[];
  confirming: string | null;
  busy: string | null;
  onApprove: (uid: string) => void;
  onDeny: (uid: string) => void;
}) {
  if (props.rows.length === 0) return <p className="text-sm text-[var(--muted-foreground)]">{T.empty}</p>;
  return (
    <ul className="flex flex-col divide-y divide-[var(--border)]" data-testid="account-requests-list">
      {props.rows.map((r) => (
        <li key={r.uid} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div className="flex flex-col">
            <span className="text-sm font-medium">{personName(r.uid, props.members)}</span>
            <span className="text-xs text-[var(--muted-foreground)]">
              {T.requestedOn} {r.requestedAt > 0 ? new Date(r.requestedAt).toLocaleDateString() : ""}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant={props.confirming === r.uid ? "danger" : "outline"} className="min-h-11" disabled={props.busy !== null} onClick={() => props.onApprove(r.uid)}>
              {props.confirming === r.uid ? T.confirmApprove : T.approve}
            </Button>
            <Button type="button" variant="ghost" className="min-h-11" disabled={props.busy !== null} onClick={() => props.onDeny(r.uid)}>
              {T.deny}
            </Button>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** T-022: restore requests. The new account is not on the roster, so the row shows the name and verified email the request carries. */
export function RelinkRequestsList(props: { rows: readonly RelinkRequestRow[]; confirming: string | null; busy: string | null; onApprove: (uid: string) => void; onDeny: (uid: string) => void }) {
  if (props.rows.length === 0) return <p className="text-sm text-[var(--muted-foreground)]">{T.relinkEmpty}</p>;
  return (
    <ul className="flex flex-col divide-y divide-[var(--border)]" data-testid="relink-requests-list">
      {props.rows.map((r) => (
        <li key={r.uid} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div className="flex flex-col">
            <span className="text-sm font-medium">{r.name}</span>
            <span className="text-xs text-[var(--muted-foreground)]">
              {r.email} · {T.relinkStatus[r.status] ?? r.status}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {r.status !== "running" && (
              <Button type="button" variant={props.confirming === r.uid ? "danger" : "outline"} className="min-h-11" disabled={props.busy !== null} onClick={() => props.onApprove(r.uid)}>
                {props.confirming === r.uid ? T.confirmRelink : T.approveRelink}
              </Button>
            )}
            {r.status === "pending" && (
              <Button type="button" variant="ghost" className="min-h-11" disabled={props.busy !== null} onClick={() => props.onDeny(r.uid)}>
                {T.deny}
              </Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Admin Panel > Account requests (T-025; verified team admins, the same tab in both programs, shown only while the deletion switch is ON). One server read when the
 * tab opens and one per Refresh or action, never a listener. Approve needs a second click; Delete a member needs the typed word. The server decides who is a
 * verified admin and refuses everyone else (the message is shown here).
 */
export function AccountRequestsPanel() {
  const program = useProgram();
  const { profile, user } = useAuth();
  const teamId = profile?.teamId || null;
  const { members } = useTeamMembers(teamId);
  const [rows, setRows] = useState<AccountRequestRow[] | null>(null);
  const [relinks, setRelinks] = useState<RelinkRequestRow[] | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);
  const [target, setTarget] = useState("");
  const [typed, setTyped] = useState("");
  const candidates = useMemo(() => deletableMembers(members, user?.uid), [members, user?.uid]);

  const load = useCallback(async () => {
    if (!teamId) return;
    setReadError(null);
    try {
      const res = await accountRequestsApi.list(program, teamId);
      setRows(res.requests);
      setRelinks(res.relinks ?? []);
    } catch (err) {
      setRows(null);
      setRelinks(null);
      setReadError(errorText(err, T.readError));
    }
  }, [program, teamId]);

  useEffect(() => {
    // One read when the tab opens (and when the team changes).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  if (!teamId) return null;

  const act = async (key: string, work: () => Promise<string>) => {
    setBusy(key);
    setNote(null);
    try {
      setNote({ kind: "ok", text: await work() });
      await load();
    } catch (err) {
      setNote({ kind: "error", text: errorText(err, T.readError) });
    } finally {
      setBusy(null);
      setConfirming(null);
    }
  };

  const approve = (uid: string) => {
    if (confirming !== uid) return setConfirming(uid);
    void act(uid, async () => {
      await accountRequestsApi.approve(program, teamId, uid);
      return T.approved;
    });
  };
  const deny = (uid: string) =>
    void act(uid, async () => {
      await accountRequestsApi.deny(program, teamId, uid);
      return T.deniedNote;
    });
  const approveRelink = (uid: string) => {
    const key = `relink:${uid}`;
    if (confirming !== key) return setConfirming(key);
    void act(key, async () => ((await accountRequestsApi.approveRelink(program, teamId, uid)).status === "relinked" ? T.relinkDone : T.relinkRunning));
  };
  const denyRelink = (uid: string) =>
    void act(`relink:${uid}`, async () => {
      await accountRequestsApi.denyRelink(program, teamId, uid);
      return T.deniedNote;
    });
  const deleteMember = () =>
    void act("delete", async () => {
      const r = await accountRequestsApi.deleteMember(program, teamId, target, typed);
      setTarget("");
      setTyped("");
      return r.status === "removed" ? T.removed : T.deleted;
    });

  return (
    <div className="flex flex-col gap-4" data-testid="account-requests-panel">
      <GlassPanel className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">{T.title}</h2>
          <Button type="button" variant="glass" className="min-h-11" onClick={() => void load()} disabled={busy !== null}>
            {T.refresh}
          </Button>
        </div>
        <p className="text-sm text-[var(--muted-foreground)]">{T.intro}</p>
        {readError ? (
          <p role="alert" className="text-sm text-red-400">
            {readError}
          </p>
        ) : rows === null ? null : (
          <AccountRequestsList rows={rows} members={members} confirming={confirming} busy={busy} onApprove={approve} onDeny={deny} />
        )}
        {note && (
          <p role={note.kind === "error" ? "alert" : "status"} className={note.kind === "error" ? "text-sm text-red-400" : "text-sm text-[var(--muted-foreground)]"}>
            {note.text}
          </p>
        )}
      </GlassPanel>

      {relinks !== null && (
        <GlassPanel className="flex flex-col gap-3">
          <h3 className="text-base font-semibold">{T.relinkTitle}</h3>
          <p className="text-sm text-[var(--muted-foreground)]">{T.relinkIntro}</p>
          <RelinkRequestsList rows={relinks} confirming={confirming?.startsWith("relink:") ? confirming.slice(7) : null} busy={busy} onApprove={approveRelink} onDeny={denyRelink} />
        </GlassPanel>
      )}

      <GlassPanel className="flex flex-col gap-3">
        <h3 className="flex items-center gap-2 text-base font-semibold">
          <UserX className="h-4 w-4" aria-hidden /> {T.deleteTitle}
        </h3>
        <p className="text-sm text-[var(--muted-foreground)]">{T.deleteHint}</p>
        {candidates.length === 0 ? (
          <p className="text-sm text-[var(--muted-foreground)]">{T.noMembers}</p>
        ) : (
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              deleteMember();
            }}
          >
            <Select value={target} onValueChange={setTarget}>
              <SelectTrigger className="w-full sm:w-72" aria-label={T.pickMember}>
                <SelectValue placeholder={T.pickMember}>{target ? personName(target, members) : T.pickMember}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {candidates.map((m) => (
                  <SelectItem key={m.uid} value={m.uid}>
                    {shownName(m)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div>
              <Label htmlFor="delete-member-confirm">{T.deleteConfirm}</Label>
              <Input id="delete-member-confirm" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={DELETE_CONFIRMATION_WORD} autoComplete="off" disabled={busy !== null} />
            </div>
            <Button type="submit" variant="danger" className="min-h-11 self-start" disabled={busy !== null || target === "" || typed !== DELETE_CONFIRMATION_WORD}>
              {T.deleteSubmit}
            </Button>
          </form>
        )}
      </GlassPanel>
    </div>
  );
}
