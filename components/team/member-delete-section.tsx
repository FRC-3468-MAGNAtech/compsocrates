"use client";

import { useState } from "react";
import { UserX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { DELETE_CONFIRMATION_WORD } from "@/lib/deletion/constants";
import { ACCOUNT_REQUESTS_TEXT as T } from "@/lib/deletion/strings";
import type { TeamMember } from "@/lib/team-members";

/**
 * T-025: whether Team Management's member editor offers "Delete member". The same people as Admin Panel > Account requests: only while the deletion switch is ON,
 * only to an admin, never for themselves, another admin or the owner. The server checks all of it again (a verified admin, the target not an admin).
 */
export function canOfferMemberDelete(member: Pick<TeamMember, "uid" | "isAdmin" | "isOwner">, opts: { selfUid: string | null | undefined; isAdmin: boolean; deletionOn: boolean }): boolean {
  return opts.deletionOn && opts.isAdmin && !!opts.selfUid && member.uid !== opts.selfUid && !member.isAdmin && !member.isOwner;
}

/** The typed-word delete at the foot of the member editor. `onDelete` calls the existing `delete-member` action and throws with a readable message on refusal. */
export function MemberDeleteSection({ onDelete, disabled }: { onDelete: (confirm: string) => Promise<"started" | "removed">; disabled?: boolean }) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const done = note?.kind === "ok";

  const submit = async () => {
    setBusy(true);
    setNote(null);
    try {
      const status = await onDelete(typed);
      setNote({ kind: "ok", text: status === "removed" ? T.removed : T.deleted });
    } catch (err) {
      setNote({ kind: "error", text: err instanceof Error ? err.message : T.readError });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="glass-card flex flex-col gap-3 p-4"
      data-testid="member-delete-section"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex items-center gap-2 text-sm font-medium">
        <UserX className="h-4 w-4" aria-hidden /> {T.deleteTitle}
      </div>
      <p className="text-xs text-[var(--muted-foreground)]">{T.editorDeleteHint}</p>
      <div>
        <Label htmlFor="member-editor-delete-confirm">{T.deleteConfirm}</Label>
        <Input
          id="member-editor-delete-confirm"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={DELETE_CONFIRMATION_WORD}
          autoComplete="off"
          disabled={disabled || busy || done}
        />
      </div>
      <Button type="submit" variant="danger" className="min-h-11 self-start" disabled={disabled || busy || done || typed !== DELETE_CONFIRMATION_WORD}>
        {T.deleteSubmit}
      </Button>
      {note && (
        <p role={note.kind === "error" ? "alert" : "status"} className={note.kind === "error" ? "text-sm text-red-400" : "text-sm text-[var(--muted-foreground)]"}>
          {note.text}
        </p>
      )}
    </form>
  );
}
