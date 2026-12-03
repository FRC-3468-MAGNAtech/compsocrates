// Scout Accuracy's Role filter offers only the roles some member of the team holds (T-059), the roster-wide counterpart of My Scouting's
// personal role options. Pure, so it is unit tested. The engine filters by a member's primary or secondary role, so a role nobody holds
// could only ever give an empty leaderboard.
import { ROLES, sortRolesCanonical, type RoleId } from "@/lib/roles";

type MemberRoles = { primaryRole: RoleId; secondaryRoles: readonly RoleId[] };

/** The roles held (primary or secondary) by at least one member, in the app's canonical role order, with their labels. */
export function teamRoleOptions(members: readonly MemberRoles[]): { id: RoleId; label: string }[] {
  const held = new Set<RoleId>();
  for (const m of members) {
    held.add(m.primaryRole);
    for (const r of m.secondaryRoles) held.add(r);
  }
  return sortRolesCanonical([...held])
    .map((id) => ROLES.find((r) => r.id === id))
    .filter((r): r is NonNullable<typeof r> => r !== undefined)
    .map((r) => ({ id: r.id, label: r.label }));
}
