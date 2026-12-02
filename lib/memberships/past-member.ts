import type { MembershipDoc } from "@/lib/memberships/model";
import { membershipToMember } from "@/lib/memberships/roster-member";
import type { TeamMember } from "@/lib/team-members";

// T-055: a person who left or was removed keeps their profile. The roster (`users where teamId ==`) no longer lists them, so a profile page that only looks
// at the roster says "We couldn't find that person". These pure helpers let a verified admin open a former member's profile from the membership snapshot
// (name and role as they were when the person left). No Firebase, no React here.

/** The former member a membership describes, or null unless it is a PAST membership of exactly this person and team. */
export function formerMemberOf(m: MembershipDoc | null | undefined, uid: string, teamId: string): TeamMember | null {
  if (!m || m.status !== "past" || m.uid !== uid || m.teamId !== teamId) return null;
  return membershipToMember(m);
}

/** The roster with `person` added when it is not on it (so the stats engine has a row for a former member); the same array when they are already there. */
export function withPerson(members: readonly TeamMember[], person: TeamMember): TeamMember[] {
  return members.some((m) => m.uid === person.uid) ? (members as TeamMember[]) : [...members, person];
}

/** "Left Mar 3, 2026" / "Removed ..." wording inputs for the profile banner: who ended it and when (null = unknown). */
export type FormerMemberNote = { how: "left" | "removed"; leftAt: number | null };

export function formerMemberNote(m: Pick<MembershipDoc, "endedBy" | "leftAt">): FormerMemberNote {
  return { how: m.endedBy === "admin" ? "removed" : "left", leftAt: m.leftAt && m.leftAt > 0 ? m.leftAt : null };
}
