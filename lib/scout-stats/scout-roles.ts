import type { RoleId } from "@/lib/roles";

/** T-391: the roles that make a member a scout for the scout-to-member ratio (every role whose job is scouting). */
export const SCOUT_ROLE_IDS: readonly RoleId[] = ["match-scout", "pit-scout", "lead-scout", "guest"];

/** Does this member hold a scouting role (primary or secondary)? */
export function isScoutMember(member: { primaryRole?: RoleId | null; secondaryRoles?: readonly RoleId[] | null }): boolean {
  if (member.primaryRole && SCOUT_ROLE_IDS.includes(member.primaryRole)) return true;
  return (member.secondaryRoles ?? []).some((role) => SCOUT_ROLE_IDS.includes(role));
}
