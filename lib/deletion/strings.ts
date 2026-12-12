/**
 * Every word the account deletion screens say, in one place (the dialog, the sign-in notice, the Admin Panel tab), the same for both programs. This is not legal
 * advice and says nothing about the law: the only policy statement is "your team's policy applies". Facts only: what is kept, what is deleted, that it cannot be undone.
 */
export const DELETION_TEXT = {
  sectionTitle: "Delete account",
  sectionIntro: "Ask for this account and the personal information tied to it to be deleted. A team admin approves the request. This cannot be undone.",
  open: "Request account deletion…",
  dialogTitle: "Request account deletion?",
  /** What is kept, what is deleted, that it cannot be undone, and the policy line. */
  keptTitle: "What stays",
  kept: [
    "Scouting entries, practice sessions, form entries, attendance and pick lists you were part of stay with your team, so team numbers and scouting accuracy do not change.",
    "They show “Former member” instead of your name. Team records that name you (the audit log, forms you made) also say “Former member”.",
    "Your email address is kept, so that if you make a new account with the same email, a team admin can give that data back to it.",
    "Robot photos uploaded for the team belong to the team and stay.",
  ],
  deletedTitle: "What is deleted",
  deleted: [
    "Your profile, picture and notification settings.",
    "Your join requests, private practice and anything else that was only yours.",
    "Your sign-in. The deletion starts when a team admin approves your request (at once if your teams have no other admin) and finishes in about an hour or more.",
  ],
  irreversible: "This cannot be undone. Deleted information cannot be restored, and you cannot sign in to this account again.",
  policy: "Your team's policy applies to what a team keeps.",
  confirmLabel: "Type DELETE to confirm",
  confirmPlaceholder: "DELETE",
  submit: "Request deletion",
  submitting: "Sending…",
  cancel: "Cancel",
  close: "Close",
  /** T-025: the request is waiting for an admin (shown in the dialog right after asking, and on the page later). */
  requestedTitle: "Request sent",
  requested: "A team admin must approve it. Until then nothing is deleted, and you can cancel the request on this page.",
  pending: "Your deletion request is waiting for a team admin's approval. Nothing is deleted until then.",
  denied: "A team admin declined your deletion request. Talk to your team, or dismiss this and ask again.",
  cancelRequest: "Cancel request",
  dismiss: "Dismiss",
  /** The state after the request was accepted. */
  inProgressTitle: "Deletion in progress",
  inProgress: "Your account is being deleted. You are being signed out. It can take an hour or more to finish.",
  signOut: "Sign out now",
  /** The sign-in screen's notice for an account that is being deleted (`auth/user-disabled`). */
  signInBlocked: "This account is being deleted.",
  /** Refusals the server gives, in words the person can act on. */
  errors: {
    last_admin: "You are the only admin or owner of a team that still has other members. Transfer ownership or make another member an admin first, or leave the team, then try again.",
    platform_owner: "This account cannot be deleted here.",
    deletion_in_progress: "Your account is already being deleted.",
    reauth_required: "Confirm it's you: sign in again, then retry.",
    not_confirmed: "Type DELETE to confirm.",
    rate_limited: "Too many attempts. Try again in a while.",
    quota_exceeded: "The service is busy right now. Try again in a little while.",
    timeout: "The server took too long to answer. Check whether you were signed out, and try again if not.",
    not_verified_admin: "Only a verified admin of this team can do this.",
    no_such_request: "That request is no longer waiting. Refresh the list.",
    target_admin: "Admins can't delete another admin or the owner.",
    not_a_member: "That person is not a member of this team any more.",
    not_self: "Use Account settings to delete your own account.",
    no_former_account: "No former account with this verified email was found.",
    former_account_gone: "The former account's data can no longer be restored.",
    relink_running: "That restore has already started.",
  } as Record<string, string>,
  generic: "Could not send the request. Try again.",
} as const;

export function friendlyDeletionError(code: string | null | undefined, fallback?: string): string {
  if (code && code in DELETION_TEXT.errors) return DELETION_TEXT.errors[code];
  return fallback && fallback.trim() !== "" ? fallback : DELETION_TEXT.generic;
}

/** T-022: the Account page's offer to get a former account's data back (only for a verified email that matches a deleted account's kept email). */
export const RELINK_TEXT = {
  title: "Data from a former account",
  found: "Data from a former account with this email was found (its scouting and team records, kept as “Former member”). Ask a team admin to restore it to this account.",
  ask: "Ask to restore it",
  asking: "Sending…",
  pending: "Your request to restore a former account's data is waiting for a team admin of that account's team.",
  running: "A team admin approved it: the data is being restored to this account.",
  denied: "A team admin declined to restore the former account's data.",
  cancel: "Cancel request",
  dismiss: "Dismiss",
} as const;

/** T-025: Admin Panel > Account requests (verified team admins, both programs). People are named from the team's roster, never by uid. */
export const ACCOUNT_REQUESTS_TEXT = {
  title: "Account requests",
  intro: "Members of this team who asked for their account to be deleted. Approving starts the deletion: about 70 minutes later their personal information is deleted, their scouting stays with the team as “Former member”, and their email is kept so a new account with that email can ask for the data back.",
  empty: "No requests are waiting.",
  refresh: "Refresh",
  requestedOn: "Asked",
  approve: "Approve",
  confirmApprove: "Approve: delete this account",
  deny: "Deny",
  approved: "Approved. The deletion has started.",
  deniedNote: "Denied. The member sees that the request was declined.",
  deleteTitle: "Delete a member",
  deleteHint: "Deletes a member's account the same way. A member who is also on another team is only removed from this team. Admins and the owner can't be deleted here.",
  pickMember: "Choose a member",
  noMembers: "No member can be deleted here (admins and the owner are left out).",
  deleteConfirm: "Type DELETE to confirm",
  deleteSubmit: "Delete member",
  deleted: "The deletion has started.",
  removed: "They are on another team too, so they were removed from this team only.",
  /** T-025: the same delete inside Team Management's member editor. */
  editorDeleteHint: "Deletes this member's account the same way as Admin Panel > Account requests. If they are also on another team, they are only removed from this team.",
  readError: "Couldn't load the requests.",
  /** T-022: restore requests (the person is a NEW account, so not on the roster: their name and the matched email are shown). */
  relinkTitle: "Restore requests",
  relinkIntro: "A new account with the same verified email as a deleted member asks for that member's kept data (scouting and team records shown as “Former member”). Approving moves it to the new account and shows their name on it. It does not add them to the team.",
  relinkEmpty: "No restore requests are waiting.",
  approveRelink: "Restore",
  confirmRelink: "Restore: move the data",
  relinkDone: "Restored.",
  relinkRunning: "Restoring. It continues in the background if it takes long.",
  relinkStatus: { pending: "Waiting", running: "Restoring", stalled: "Stopped: press Restore again" } as Record<string, string>,
} as const;

/** The Admin Panel tab (platform owner). Opaque ids and statuses only. */
export const DELETION_ADMIN_TEXT = {
  title: "Account deletions",
  intro: "Deletions in progress, by opaque id. A deletion waits about 70 minutes after the account is disabled, then rewrites and deletes in runs; a stalled one needs Resume.",
  empty: "No deletions in progress.",
  refresh: "Refresh",
  resume: "Resume",
  startTitle: "Delete an account for someone",
  startHint: "Enter the account's uid. A platform owner's account cannot be deleted here.",
  startConfirm: "Type DELETE to confirm",
  startSubmit: "Start deletion",
  statusLabels: { running: "Running", cooldown: "Waiting (cooldown)", stalled: "Stalled" } as Record<string, string>,
} as const;
