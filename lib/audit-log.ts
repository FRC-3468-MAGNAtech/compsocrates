"use client";

import { addDoc, collection, doc, onSnapshot, query, serverTimestamp, where } from "@/lib/firebase/metered";
import { useEffect, useState } from "react";
import { DEFAULT_PROGRAM, type ProgramId } from "@/config/programs/types";
import { db, isFirebaseConfigured } from "@/lib/firebase/client";
import { readFailureReporter } from "@/lib/read-failures";
import { programPath } from "@/lib/firebase/paths";
import { useProgram } from "@/lib/program/context";

/**
 * P5: every admin-only scout-data action (Hard Reset, Dismiss Flag, Exclude/
 * Include) writes one of these; P9 adds the Admin Panel's own session/entry
 * edit, rescore, and backup actions. `firestore.rules` never restricts this
 * field's value (only `uid`/`teamId` on create), so adding a new action here
 * needs no rules change.
 */
export type AuditAction =
  | "hard-reset-scout-data"
  | "dismiss-flag"
  | "exclude-session"
  | "include-session"
  | "edit-entry"
  | "rescore-event"
  | "rescore-sessions"
  | "refresh-official-scores"
  // T-339 / T-342 / T-343: official scores entered by hand (Admin Panel > Rescore)
  | "enter-official-score"
  | "exclude-official-score"
  | "remove-official-score"
  | "export-backup"
  | "edit-member-roles"
  // Memberships build 2: join decisions, leaving and removal
  | "approve-join-request"
  | "deny-join-request"
  | "leave-team"
  | "remove-member"
  | "approve-team-application"
  | "request-ownership-transfer"
  | "transfer-ownership"
  | "decline-ownership-transfer"
  | "cancel-ownership-transfer"
  | "force-transfer-ownership"
  | "edit-pick-list"
  | "create-changelog-entry"
  | "edit-changelog-entry"
  | "delete-changelog-entry"
  | "edit-credits"
  | "edit-match-library"
  // P22: the Form Builder
  | "create-form"
  | "publish-form"
  | "restore-form-version"
  | "discard-form-draft"
  | "archive-form"
  | "unarchive-form"
  | "reset-form-to-builtin"
  | "set-active-form"
  // P23: form templates
  | "save-form-template"
  | "update-form-template"
  | "delete-form-template"
  | "use-form-template"
  | "request-template-publish"
  | "unpublish-template"
  | "template-reviewed"
  // P25: an admin cleared a teammate's profile bio / pronouns (moderation; admins can clear, never write)
  | "clear-profile-text"
  // P26: page access (the role matrix, member overrides, and deciding an access request)
  | "edit-page-access"
  | "decide-page-access-request"
  // Session F: the admin arranged the sidebar (Admin Panel > Sidebar)
  | "edit-sidebar"
  // P29: a scout edited their own earlier form entry (the log keeps what it was and what it became)
  | "edit-form-entry"
  // Batch 5a: the account's teams (add, rename, remove) and which of them a member is assigned to
  | "edit-account-teams"
  | "edit-member-teams"
  // Session 8: a team admin changed the team's achievements (renamed or hid a built-in, made or edited a custom one) or removed a member's uploaded photo
  | "edit-achievements"
  // T-046: a team admin changed the Best Scout settings (who is eligible, the weights, the minimum sessions)
  | "edit-showcase"
  // T-046: a team admin recorded or cleared a season's Best Scout winner
  // T-048: a team admin changed the outreach event windows of the Guest Scout Accuracy page
  | "edit-outreach"
  // T-113: a Judge Book editor changed the team's manual recap awards or recap dates
  | "edit-recap-awards"
  | "record-showcase-winner"
  | "clear-showcase-winner"
  | "remove-member-photo"
  // Memberships build 1: an account switched its active team (server route /api/team/switch)
  | "switch-team"
  // T-393: a team admin let a demo computer in as the team's Demo account, and when that demo ended (by the admin, or its hour was up)
  | "start-demo"
  | "end-demo"
  // T-178: an admin deleted a practice session left in progress or paused
  | "delete-unfinished-session";

export type AuditLogEntry = {
  id: string;
  teamId: string;
  uid: string;
  actorName: string;
  action: AuditAction;
  /** Free-form, action-specific context — e.g. `{ targetUid, targetName, category }` for a hard reset. */
  target: Record<string, unknown>;
  before: unknown;
  after: unknown;
  createdAt: unknown;
};

const COLLECTION = "auditLog";

function toMillis(value: unknown): number {
  if (value && typeof value === "object" && "toMillis" in value && typeof (value as { toMillis: unknown }).toMillis === "function") {
    return (value as { toMillis: () => number }).toMillis();
  }
  return 0; // not yet server-resolved (pending write) — sorts last, fine for a log that's about to get a real timestamp any moment
}

/** The document written for one audit entry — shared by logAuditEvent() and by callers that must write the entry in the *same batch* as the change it records (see lib/team-members.ts). */
export function buildAuditEntry(
  teamId: string,
  uid: string,
  actorName: string,
  action: AuditAction,
  target: Record<string, unknown>,
  before: unknown,
  after: unknown
) {
  return { teamId, uid, actorName, action, target, before, after, createdAt: serverTimestamp() };
}

/** A new, empty `auditLog` doc ref — for batched writes that need the ref up front. */
export function newAuditLogRef(program: ProgramId = DEFAULT_PROGRAM) {
  return doc(collection(db, programPath(program, COLLECTION)));
}

export async function logAuditEvent(
  teamId: string,
  uid: string,
  actorName: string,
  action: AuditAction,
  target: Record<string, unknown>,
  before: unknown,
  after: unknown,
  program: ProgramId = DEFAULT_PROGRAM
): Promise<void> {
  await addDoc(collection(db, programPath(program, COLLECTION)), buildAuditEntry(teamId, uid, actorName, action, target, before, after));
}

/**
 * Realtime, most recent first — read by the Admin Panel's Audit Log tab
 * (P9). Sorts client-side (not `orderBy` in the query) to avoid needing a
 * composite index for what's still a small, single-field-filtered log;
 * revisit if `auditLog` ever grows enough to need a real query pattern.
 */
export function useAuditLog(teamId: string | null) {
  const program = useProgram();
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [loaded, setLoaded] = useState(() => !isFirebaseConfigured());

  useEffect(() => {
    if (!teamId || !isFirebaseConfigured()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setEntries([]);
      setLoaded(true);
      return;
    }
    const path = programPath(program, COLLECTION);
    const q = query(collection(db, path), where("teamId", "==", teamId));
    // A failed read is shown in the shell's banner (T-176), so an empty log is never a silent stand-in for "couldn't read it".
    const reporter = readFailureReporter("Couldn't load the audit log", `${path} where teamId == ours`);
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        reporter.ok();
        const next = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AuditLogEntry);
        next.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setEntries(next);
        setLoaded(true);
      },
      (err) => {
        reporter.fail(err);
        setEntries([]);
        setLoaded(true);
      }
    );
    return unsubscribe;
  }, [teamId, program]);

  return { entries, loaded };
}
