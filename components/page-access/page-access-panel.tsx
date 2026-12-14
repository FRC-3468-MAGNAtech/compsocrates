"use client";

import { useId, useState } from "react";
import { KeyRound, Table2 } from "lucide-react";
import { MemberAccessEditor, PreviewAsMember, RequestsList } from "@/components/page-access/parts";
import { MembersMatrix } from "@/components/page-access/members-matrix";
import { RoleMatrix } from "@/components/page-access/role-matrix";
import { useAccessPageGroups } from "@/components/page-access/use-page-groups";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/lib/auth";
import { useProgram } from "@/lib/program/context";
import { hasCoachPowers, setMemberCoachPowers, setMemberPageState, setOpenRestriction, setRoleGrant, type MemberPageState, type PageAccessConfig } from "@/lib/page-access/access";
import { decidePageAccessRequest, describeSaveFailure, updatePageAccess, usePageAccess, usePageAccessRequests, type PageAccessRequest } from "@/lib/page-access/store";
import { getRole, type RoleId } from "@/lib/roles";
import type { TeamMember } from "@/lib/team-members";
import { useTeamMembers } from "@/lib/team-members";
import { shownName } from "@/lib/people/display-name";

type Tab = "requests" | "roles" | "members";

const asAccessUser = (m: TeamMember) => ({ uid: m.uid, name: m.name, isAdmin: m.isAdmin, isOwner: m.isOwner, primaryRole: m.primaryRole, secondaryRoles: m.secondaryRoles });

/**
 * T-221: the per-person "Team Coach powers" switch, shown for a member who holds the Team Mentor role (not an admin or the owner, who keep
 * everything). Off: their Team Mentor role counts as Match Scout everywhere (pages, Judge Book, Pick List, re-scout flags, recommending).
 */
function CoachPowersSwitch({ member, config, onSet, disabled }: { member: TeamMember; config: PageAccessConfig; onSet: (on: boolean) => void; disabled?: boolean }) {
  const id = useId();
  const on = hasCoachPowers(config, member.uid);
  return (
    <div className="glass-card flex items-start justify-between gap-4 p-4" data-testid="coach-powers-switch">
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={id} className="text-sm font-semibold">
          Team Coach powers
        </label>
        <p className="text-xs text-[var(--muted-foreground)]">
          {on
            ? `${shownName(member)} has a Team Coach's powers through the Team Mentor role.`
            : `Off: ${shownName(member)}'s Team Mentor role counts as Match Scout, so they have a Match Scout's powers. Their other roles stay.`}
        </p>
      </div>
      <Switch id={id} checked={on} disabled={disabled} onCheckedChange={(v) => onSet(v)} aria-label={`Team Coach powers for ${shownName(member)}`} />
    </div>
  );
}

const holdsMentorRole = (m: TeamMember) => m.primaryRole === "team-mentor" || (m.secondaryRoles ?? []).includes("team-mentor");

/** One member's editor plus their "Preview as member" (shared by the Members tab and Team Management's Page access dialog). */
export function MemberAccessBody({
  member,
  config,
  onSet,
  onSetCoachPowers,
  disabled,
}: {
  member: TeamMember;
  config: PageAccessConfig;
  onSet: (pageId: string, state: MemberPageState) => void;
  onSetCoachPowers?: (on: boolean) => void;
  disabled?: boolean;
}) {
  const user = asAccessUser(member);
  return (
    <div className="flex flex-col gap-5">
      {onSetCoachPowers && holdsMentorRole(member) && !member.isAdmin && !member.isOwner && (
        <CoachPowersSwitch member={member} config={config} onSet={onSetCoachPowers} disabled={disabled} />
      )}
      <MemberAccessEditor member={user} config={config} onSet={onSet} disabled={disabled} />
      {!member.isAdmin && !member.isOwner && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Preview as {shownName(member)}</h3>
          <PreviewAsMember member={user} config={config} />
        </div>
      )}
    </div>
  );
}

/**
 * Admin Panel > Page Access, as plain props: Requests (approve adds a grant, deny declines), the role matrix, and the member
 * overrides with their effective access and "Preview as member". The connected panel below wires it to Firestore.
 */
export function PageAccessPanelView({
  config,
  members,
  requests,
  onToggleRole,
  onToggleOpenRole,
  onSetMemberPage,
  onSetCoachPowers,
  onDecide,
  busyId,
  error,
  initialTab = "roles",
  initialMemberUid,
  initialAllMembers = false,
}: {
  config: PageAccessConfig;
  members: TeamMember[];
  requests: PageAccessRequest[];
  onToggleRole: (role: RoleId, pageId: string, on: boolean) => void;
  /** Close (`restricted` true) or re-open an open page for a role. */
  onToggleOpenRole: (role: RoleId, pageId: string, restricted: boolean) => void;
  onSetMemberPage: (member: TeamMember, pageId: string, state: MemberPageState) => void;
  /** T-221: turn one Team Mentor's Team Coach powers on or off. */
  onSetCoachPowers?: (member: TeamMember, on: boolean) => void;
  onDecide: (request: PageAccessRequest, approve: boolean) => void;
  busyId?: string | null;
  error?: string | null;
  initialTab?: Tab;
  initialMemberUid?: string;
  initialAllMembers?: boolean;
}) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [memberUid, setMemberUid] = useState<string | null>(initialMemberUid ?? null);
  const [allMembers, setAllMembers] = useState(initialAllMembers);
  const [highlightRole, setHighlightRole] = useState<RoleId | null>(null);
  const groups = useAccessPageGroups();
  const pending = requests.filter((r) => r.status === "pending").length;
  const sorted = [...members].sort((a, b) => a.name.localeCompare(b.name));
  const member = sorted.find((m) => m.uid === memberUid) ?? null;

  return (
    <div className="flex flex-col gap-4" data-testid="page-access-panel">
      <GlassPanel className="flex flex-col gap-1">
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <KeyRound className="h-4 w-4" aria-hidden /> Page access
        </h2>
        <p className="text-sm text-[var(--muted-foreground)]">
          Choose who can open each page. Admins and the owner can always open everything; the Admin Panel is admin-only. Pages that are open to everyone by default start fully ticked for every role, and you can still untick a role. A few pages (the Dashboard and the personal pages) are always available and can&apos;t be closed.
        </p>
      </GlassPanel>

      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
        <TabsList className="max-w-full overflow-x-auto" aria-label="Page access">
          <TabsTrigger value="requests" className="shrink-0 whitespace-nowrap" data-testid="pa-tab-requests">
            Requests
            {pending > 0 && (
              <span className="ml-2 rounded-full bg-[var(--color-primary)] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--color-primary-foreground)]" aria-label={`${pending} waiting`} data-testid="pending-count">
                {pending}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="roles" className="shrink-0 whitespace-nowrap" data-testid="pa-tab-roles">
            Roles
          </TabsTrigger>
          <TabsTrigger value="members" className="shrink-0 whitespace-nowrap" data-testid="pa-tab-members">
            Members
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {error && (
        <p role="alert" data-testid="page-access-error" className="text-sm text-red-300">
          {error}
        </p>
      )}

      {tab === "requests" && <RequestsList requests={requests} onDecide={onDecide} busyId={busyId} />}

      {tab === "roles" && (
        <div className="flex flex-col gap-2">
          <p className="text-xs text-[var(--muted-foreground)]">A member can open a page when their primary or a secondary role is ticked. Changes save as you tick. Admins always keep Page Access and the Admin Panel.</p>
          <RoleMatrix config={config} groups={groups} onToggle={onToggleRole} onToggleOpen={onToggleOpenRole} highlightRole={highlightRole} />
        </div>
      )}

      {tab === "members" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="w-full max-w-sm">
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]" htmlFor="pa-member">
                Member
              </label>
              <Select
                value={memberUid ?? ""}
                onValueChange={(uid) => {
                  setMemberUid(uid);
                  setAllMembers(false);
                }}
              >
                <SelectTrigger id="pa-member" data-testid="pa-member-select">
                  <SelectValue placeholder="Pick a member">{member ? `${shownName(member)} · ${getRole(member.primaryRole).label}` : undefined}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {sorted.map((m) => (
                    <SelectItem key={m.uid} value={m.uid}>
                      {m.name} · {getRole(m.primaryRole).label}
                      {m.isOwner ? " (owner)" : m.isAdmin ? " (admin)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button variant={allMembers ? "primary" : "glass"} aria-pressed={allMembers} onClick={() => setAllMembers((v) => !v)} className="shrink-0" data-testid="pa-all-members">
              <Table2 className="h-4 w-4" aria-hidden /> All Members
            </Button>
          </div>
          {allMembers ? (
            <MembersMatrix
              config={config}
              members={members}
              groups={groups}
              onSetMemberPage={onSetMemberPage}
              onOpenRole={(role) => {
                setHighlightRole(role);
                setTab("roles");
              }}
            />
          ) : member ? (
            <MemberAccessBody
              member={member}
              config={config}
              onSet={(pageId, state) => onSetMemberPage(member, pageId, state)}
              onSetCoachPowers={onSetCoachPowers ? (on) => onSetCoachPowers(member, on) : undefined}
            />
          ) : (
            <p className="glass-card px-4 py-6 text-center text-sm text-[var(--muted-foreground)]">Pick a member to grant or deny pages for them, see where their access comes from, and preview what they see.</p>
          )}
        </div>
      )}
    </div>
  );
}

/** The write helpers both connected views use: each edit is a transaction that applies to the latest stored config. */
function usePageAccessEditing() {
  const { user, profile } = useAuth();
  // the edit is written to the active program's account, with its audit entry
  const program = useProgram();
  const [error, setError] = useState<string | null>(null);
  const actor = user && profile ? { teamId: profile.teamId, uid: user.uid, name: profile.name } : null;

  const run = async (apply: (c: PageAccessConfig) => PageAccessConfig, change: Record<string, unknown>) => {
    if (!actor) return;
    setError(null);
    try {
      await updatePageAccess(actor, apply, change, program);
    } catch (err) {
      // A restriction is the one write the older rules reject (the new `openRestrictions` field): say so plainly instead of failing silently.
      setError(describeSaveFailure(change.kind, err));
    }
  };
  return {
    error,
    actor,
    program,
    toggleRole: (role: RoleId, pageId: string, on: boolean) => run((c) => setRoleGrant(c, role, pageId, on), { kind: "role", role, pageId, on }),
    toggleOpenRole: (role: RoleId, pageId: string, restricted: boolean) => run((c) => setOpenRestriction(c, role, pageId, restricted), { kind: "open-restriction", role, pageId, restricted }),
    setMemberPage: (member: TeamMember, pageId: string, state: MemberPageState) => run((c) => setMemberPageState(c, member.uid, pageId, state), { kind: "member", targetUid: member.uid, targetName: member.name, pageId, state }),
    setCoachPowers: (member: TeamMember, on: boolean) => run((c) => setMemberCoachPowers(c, member.uid, on), { kind: "coach-powers", targetUid: member.uid, targetName: member.name, on }),
  };
}

/** Admin Panel > Page Access, connected. */
export function PageAccessPanel() {
  const { profile } = useAuth();
  const teamId = profile?.teamId ?? null;
  const { config } = usePageAccess();
  const { members } = useTeamMembers(teamId, { live: true });
  const { requests } = usePageAccessRequests(teamId, { all: true, uid: null });
  const edit = usePageAccessEditing();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [decideError, setDecideError] = useState<string | null>(null);

  const decide = async (request: PageAccessRequest, approve: boolean) => {
    if (!edit.actor) return;
    setBusyId(request.id);
    setDecideError(null);
    try {
      await decidePageAccessRequest(edit.actor, request, approve, edit.program);
    } catch {
      setDecideError("Couldn't save that decision. Check your connection and try again.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <PageAccessPanelView
      config={config}
      members={members}
      requests={requests}
      onToggleRole={(r, p, on) => void edit.toggleRole(r, p, on)}
      onToggleOpenRole={(r, p, restricted) => void edit.toggleOpenRole(r, p, restricted)}
      onSetMemberPage={(m, p, s) => void edit.setMemberPage(m, p, s)}
      onSetCoachPowers={(m, on) => void edit.setCoachPowers(m, on)}
      onDecide={(r, a) => void decide(r, a)}
      busyId={busyId}
      error={edit.error ?? decideError}
      initialTab={requests.some((r) => r.status === "pending") ? "requests" : "roles"}
    />
  );
}

/** Team Management's per-member "Page access" button opens this: the same member editor as Admin Panel > Page Access. */
export function MemberAccessDialog({ member, open, onOpenChange }: { member: TeamMember; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { config } = usePageAccess();
  const edit = usePageAccessEditing();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogTitle className="pr-8">Page access for {shownName(member)}</DialogTitle>
        <DialogDescription>Their roles open some pages. Grant or deny a page for just them; changes save as you pick.</DialogDescription>
        <div className="mt-4 flex flex-col gap-4" data-testid="member-access-dialog">
          {edit.error && (
            <p role="alert" className="text-sm text-red-300">
              {edit.error}
            </p>
          )}
          <MemberAccessBody
            member={member}
            config={config}
            onSet={(pageId, state) => void edit.setMemberPage(member, pageId, state)}
            onSetCoachPowers={(on) => void edit.setCoachPowers(member, on)}
          />
        </div>
        <div className="mt-6 flex justify-end">
          <Button variant="glass" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
