"use client";

import { useState } from "react";
import { Copy, Eye, EyeOff } from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Button } from "@/components/ui/button";
import { MemberRow } from "@/components/team/member-row";
import { PastMembersSection } from "@/components/assignments/past-members-section";
import { JoinRequestsPanel } from "@/components/team/join-requests-panel";
import { ConfirmDialog } from "@/components/scout/confirm-dialog";
import { membershipApi, useMembershipsEnabled } from "@/lib/memberships/client";
import { friendlyMembershipError, MEMBERSHIP_TEXT } from "@/lib/memberships/strings";
import { invalidateRoster } from "@/lib/team-roster";
import { canOfferMemberDelete } from "@/components/team/member-delete-section";
import { ApiError } from "@/lib/api-client";
import { accountRequestsApi, useAccountDeletionEnabled } from "@/lib/deletion/client";
import { friendlyDeletionError } from "@/lib/deletion/strings";
import { AnnouncementsPanel } from "@/components/announcements/announcements-panel";
import { MemberEditorDialog } from "@/components/team/member-editor-dialog";
import { MemberAccessDialog } from "@/components/page-access/page-access-panel";
import { useAuth } from "@/lib/auth";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { useTeamDoc } from "@/lib/team";
import { useOurTeam } from "@/lib/our-team";
import { teamLabel } from "@/lib/team-number";
import { usePermissions } from "@/lib/permissions";
import { updateMemberAccess, useTeamMembers, type TeamMember } from "@/lib/team-members";
import { getMemberEditState, type MemberAccess } from "@/lib/member-access";

export default function TeamManagementPage() {
  const { user, profile } = useAuth();
  // Role edits are written to the active program's account; joining by code and the announcements hub exist only where they are connected.
  const program = useProgram();
  const { features } = useProgramConfig().connection;
  const { team, loaded: teamLoaded } = useTeamDoc(profile?.teamId ?? null);
  const { isAdmin, isOwner } = usePermissions();
  const { members, loaded: membersLoaded } = useTeamMembers(profile?.teamId ?? null, { live: true });
  const [showJoinCode, setShowJoinCode] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState<TeamMember | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  // Bumped on every open so the editor remounts with a draft taken from the member's current values.
  const [editorKey, setEditorKey] = useState(0);
  const [savedUid, setSavedUid] = useState<string | null>(null);
  // P26: the member whose page access is open (the same editor as Admin Panel > Page Access).
  const [accessUid, setAccessUid] = useState<string | null>(null);
  // Memberships build 2 (kill switch): ON, an admin can remove a member (a server route; the last-admin and owner rules answer in words).
  const memberships = useMembershipsEnabled();
  const [removing, setRemoving] = useState<TeamMember | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeNote, setRemoveNote] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  // Bumped after each removal so the Past Team Members section reads again.
  const [removedCount, setRemovedCount] = useState(0);
  // T-025: while the deletion switch is ON, the member editor also offers "Delete member" (the Account requests action).
  const deletionOn = useAccountDeletionEnabled();

  const adminCount = members.filter((m) => m.isAdmin).length;

  const { number: ourNumber, name: ourName } = useOurTeam();

  const handleCopyJoinCode = async () => {
    if (!team?.joinCode) return;
    try {
      await navigator.clipboard.writeText(team.joinCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard access can fail silently (permissions, insecure context); the code is still shown on screen.
    }
  };

  const actor = { uid: user?.uid ?? "", isAdmin, isOwner };
  // The roster is realtime: guard and block-reasons use the member's *current* row, while the editor's draft keeps the values it opened with.
  const liveEditing = editing ? (members.find((m) => m.uid === editing.uid) ?? editing) : null;
  const editState = (m: TeamMember) => getMemberEditState(actor, m, adminCount);

  const openEditor = (m: TeamMember) => {
    setEditing(m);
    setEditorKey((k) => k + 1);
    setEditorOpen(true);
  };

  const canRemove = (m: TeamMember) => memberships && isAdmin && m.uid !== user?.uid && !m.isOwner;

  const handleRemove = async (member: TeamMember) => {
    if (!profile) return;
    setRemoveBusy(true);
    setRemoveNote(null);
    try {
      await membershipApi.remove(program, { teamId: profile.teamId, uid: member.uid });
      invalidateRoster();
      setRemovedCount((n) => n + 1);
      setRemoveNote({ kind: "ok", text: MEMBERSHIP_TEXT.members.removed(member.name) });
    } catch (err) {
      setRemoveNote({ kind: "error", text: friendlyMembershipError(err, "Couldn't remove that member.") });
    } finally {
      setRemoveBusy(false);
      setRemoving(null);
    }
  };

  const handleDelete = async (member: TeamMember, confirm: string) => {
    if (!profile) throw new Error("Not signed in.");
    try {
      const r = await accountRequestsApi.deleteMember(program, profile.teamId, member.uid, confirm);
      invalidateRoster();
      setRemovedCount((n) => n + 1);
      return r.status;
    } catch (err) {
      throw new Error(err instanceof ApiError ? friendlyDeletionError(err.code, err.message) : "Couldn't delete that member.");
    }
  };

  const handleSave = async (member: TeamMember, changes: Partial<MemberAccess>) => {
    if (!user || !profile) return;
    // Re-checked here, not just by the button: the roster is realtime, so the
    // member (or the admin count) may have changed since the editor opened.
    if (!getMemberEditState(actor, member, adminCount).canEdit) throw new Error("not allowed");

    // One atomic batch: the role change and its audit entry land together or not at all.
    await updateMemberAccess({ teamId: profile.teamId, uid: user.uid, name: profile.name }, member, changes, program);
    // Memberships ON: the edit went through the server route; a roster row that comes from a membership is read again.
    if (memberships) invalidateRoster();
    setSavedUid(member.uid);
    setTimeout(() => setSavedUid((current) => (current === member.uid ? null : current)), 1500);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Team Management</h1>
          <p className="text-sm text-[var(--muted-foreground)]">Roles, admin access{features.joinRequests ? ", join requests, and the team join code" : ""}.</p>
        </div>
      </div>

      <GlassPanel className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">Team</div>
          {teamLoaded ? (
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              {ourNumber === null ? (
                <span className="text-xl font-semibold">{ourName ?? "No team number yet"}</span>
              ) : (
                <span className="text-xl font-semibold tabular-nums">
                  {teamLabel(ourNumber)}
                  {ourName && <span className="ml-2 text-sm font-normal text-[var(--muted-foreground)]">{ourName}</span>}
                </span>
              )}
            </div>
          ) : (
            <div className="text-xl font-semibold">Loading…</div>
          )}
        </div>
        {isAdmin && team && features.joinRequests && (
          <div className="flex items-center gap-2">
            {showJoinCode ? (
              <>
                <span className="glass-card rounded-xl px-4 py-2 font-mono text-lg tracking-[0.25em]">{team.joinCode}</span>
                <Button variant="glass" size="sm" className="gap-2" onClick={handleCopyJoinCode}>
                  <Copy className="h-4 w-4" /> {copied ? "Copied" : "Copy"}
                </Button>
              </>
            ) : null}
            <Button variant="glass" size="sm" className="gap-2" onClick={() => setShowJoinCode((v) => !v)}>
              {showJoinCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              {showJoinCode ? "Hide join code" : "Show join code"}
            </Button>
          </div>
        )}
      </GlassPanel>

      {/* CS's approval queue: people who asked to join with the team code wait here for an admin. */}
      {isAdmin && profile?.teamId && features.joinRequests && <JoinRequestsPanel teamId={profile.teamId} allowRoleChoice={team?.allowMemberRoleChoice === true} />}

      {/* CS's Team Communication hub (announcements, strategy notes, match alerts): every teammate reads and posts, a team admin deletes. */}
      {profile?.teamId && features.announcements && <AnnouncementsPanel teamId={profile.teamId} />}

      <GlassPanel className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
            Members {membersLoaded && `(${members.length})`}
          </h2>
        </div>
        {removeNote && (
          <p role={removeNote.kind === "error" ? "alert" : "status"} className={removeNote.kind === "error" ? "text-sm text-red-300" : "text-sm text-emerald-300"}>
            {removeNote.text}
          </p>
        )}
        <div className="flex flex-col gap-2">
          {!membersLoaded ? (
            <div className="glass-card h-16 animate-pulse" />
          ) : members.length === 0 ? (
            <p className="text-sm text-[var(--muted-foreground)]">No members yet.</p>
          ) : (
            members.map((m) => (
              <MemberRow
                key={m.uid}
                member={m}
                editState={editState(m)}
                highlight={savedUid === m.uid}
                onEdit={() => openEditor(m)}
                onPageAccess={isAdmin ? () => setAccessUid(m.uid) : undefined}
                onRemove={canRemove(m) ? () => setRemoving(m) : undefined}
              />
            ))
          )}
        </div>
      </GlassPanel>

      {/* T-106: the same Past Team Members section as on Assignments (admins only, memberships ON, read lazily when opened). It remounts after a removal so the person just removed is listed. */}
      {profile?.teamId && <PastMembersSection key={removedCount} teamId={profile.teamId} />}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && !removeBusy && setRemoving(null)}
        title={MEMBERSHIP_TEXT.members.confirmTitle(removing?.name ?? "")}
        description={MEMBERSHIP_TEXT.members.confirmBody}
        confirmLabel={removeBusy ? MEMBERSHIP_TEXT.members.removing : MEMBERSHIP_TEXT.members.confirmAction}
        cancelLabel="Cancel"
        onConfirm={() => {
          if (removing && !removeBusy) void handleRemove(removing);
        }}
        testId="remove-member-confirm"
      />

      {isAdmin && accessUid && members.some((m) => m.uid === accessUid) && (
        <MemberAccessDialog key={accessUid} member={members.find((m) => m.uid === accessUid)!} open onOpenChange={(o) => !o && setAccessUid(null)} />
      )}

      {editing && liveEditing && (
        <MemberEditorDialog
          key={editorKey}
          member={editing}
          open={editorOpen}
          onOpenChange={setEditorOpen}
          adminToggleBlock={editState(liveEditing).adminToggleBlock}
          onSave={(changes) => handleSave(liveEditing, changes)}
          onDelete={canOfferMemberDelete(liveEditing, { selfUid: user?.uid, isAdmin, deletionOn }) ? (confirm) => handleDelete(liveEditing, confirm) : undefined}
        />
      )}
    </div>
  );
}
