"use client";

import { KeyRound, Pencil, ShieldCheck, UserMinus } from "lucide-react";
import { MEMBERSHIP_TEXT } from "@/lib/memberships/strings";
import { motion } from "framer-motion";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HoverTip } from "@/components/ui/hover-tip";
import { getRole } from "@/lib/roles";
import { hasCoachPowers } from "@/lib/page-access/access";
import { usePageAccess } from "@/lib/page-access/store";
import { cn } from "@/lib/utils";
import { spring } from "@/lib/motion";
import type { MemberEditState } from "@/lib/member-access";
import type { TeamMember } from "@/lib/team-members";
import { shownName } from "@/lib/people/display-name";

/**
 * One roster row. Roles are always shown the same way — the primary role as a
 * coloured pill, secondary roles as uncoloured pills — and editing happens in
 * the member editor dialog (components/team/member-editor-dialog.tsx), opened
 * from the Edit button. `editState` comes from lib/member-access.ts so the
 * button mirrors what firestore.rules will actually allow. A row the viewer
 * can't edit shows a disabled Edit button whose tooltip says why — the control
 * is never silently missing (FIX2).
 */
export function MemberRow({
  member,
  editState,
  highlight,
  onEdit,
  onPageAccess,
  onRemove,
}: {
  member: TeamMember;
  editState: MemberEditState;
  /** Pulses the theme glow once — set briefly after this member was saved. */
  highlight?: boolean;
  onEdit?: () => void;
  /** P26: opens the member's page-access editor (admins only; omitted for everyone else). */
  onPageAccess?: () => void;
  /** Memberships build 2: removes the member from the team (admins only, never the owner or yourself; omitted while the memberships switch is OFF). */
  onRemove?: () => void;
}) {
  const primaryRole = getRole(member.primaryRole);
  // T-221: an admin turned this Team Mentor's Team Coach powers off (Page access): said beside the roles.
  const { config } = usePageAccess();
  const coachPowersOff = (member.primaryRole === "team-mentor" || member.secondaryRoles.includes("team-mentor")) && !hasCoachPowers(config, member.uid);

  return (
    <motion.div
      layout="position"
      transition={spring}
      animate={
        highlight
          ? { boxShadow: ["0 0 0 0 rgba(var(--glow),0)", "0 0 36px 4px rgba(var(--glow),0.55)", "0 0 0 0 rgba(var(--glow),0)"] }
          : { boxShadow: "0 0 0 0 rgba(var(--glow),0)" }
      }
      className="glass-card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex min-w-0 items-center gap-3">
        <Avatar name={member.name} size="sm" avatar={member.avatar} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-medium">{member.name}</span>
            {/* T-324: admins see the legal name here, and the preferred name the rest of the app shows. */}
            {shownName(member) !== member.name && <span className="truncate text-xs text-[var(--muted-foreground)]">goes by {shownName(member)}</span>}
            {member.isOwner && (
              <Badge variant="glass" className="shrink-0 gap-1 text-[10px]">
                <ShieldCheck className="h-3 w-3" /> Owner
              </Badge>
            )}
            {member.isAdmin && !member.isOwner && (
              <Badge variant="glass" className="shrink-0 gap-1 text-[10px]">
                <ShieldCheck className="h-3 w-3" /> Admin
              </Badge>
            )}
          </div>
          <div className="truncate text-xs text-[var(--muted-foreground)]">{member.email}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", primaryRole.className)}>{primaryRole.label}</span>
        {member.secondaryRoles.map((id) => (
          <Badge key={id} variant="glass" className="text-[10px]">
            {getRole(id).label}
          </Badge>
        ))}
        {coachPowersOff && (
          <Badge variant="glass" className="text-[10px]" data-testid={`coach-powers-off-${member.uid}`}>
            Match Scout powers
          </Badge>
        )}

        {onPageAccess && (
          <Button size="sm" variant="glass" className="gap-1.5" onClick={onPageAccess} aria-label={`Page access for ${member.name}`} data-testid={`page-access-${member.uid}`}>
            <KeyRound className="h-3.5 w-3.5" /> Page access
          </Button>
        )}

        {onRemove && (
          <Button size="sm" variant="glass" className="min-h-11 gap-1.5 text-red-300 sm:min-h-0" onClick={onRemove} aria-label={`${MEMBERSHIP_TEXT.members.remove}: ${member.name}`} data-testid={`remove-member-${member.uid}`}>
            <UserMinus className="h-3.5 w-3.5" /> {MEMBERSHIP_TEXT.members.remove}
          </Button>
        )}

        {editState.canEdit ? (
          <Button size="sm" variant="glass" className="gap-1.5" onClick={onEdit} aria-label={`Edit ${member.name}`}>
            <Pencil className="h-3.5 w-3.5" /> Edit
          </Button>
        ) : (
          <HoverTip content={editState.lockedReason ?? "You can't edit this member."} align="end">
            <Button size="sm" variant="glass" className="gap-1.5" disabled aria-label={`Edit ${member.name} (not available)`}>
              <Pencil className="h-3.5 w-3.5" /> Edit
            </Button>
          </HoverTip>
        )}
      </div>
    </motion.div>
  );
}
