import { formatMatchIdLong } from "@/lib/analytics/cs-docs";
import type { ScoutRescoutMarks } from "@/lib/analytics/rescout-checks";
import { COACH_LEVEL_ROLE_IDS, type RoleId } from "@/lib/roles";

// T-099: what Scout Accuracy shows of the re-scout checks. The "verified" mark is for everyone; the flags (who may be skewing data) only for Team Mentors, Team Coaches
// and admins.

export type RescoutFlagViewer = { isAdmin: boolean; primaryRole: RoleId; secondaryRoles: RoleId[] };

/** Admins, and members whose primary or secondary role is Team Coach or Team Mentor. */
export function canSeeRescoutFlags(profile: RescoutFlagViewer | null | undefined): boolean {
  if (!profile) return false;
  if (profile.isAdmin) return true;
  return [profile.primaryRole, ...(profile.secondaryRoles ?? [])].some((r) => COACH_LEVEL_ROLE_IDS.includes(r));
}

export type FlagSummary = {
  count: number;
  /** The highest suspicion share among this scout's flagged alliances (null when the scout's own robot was not compared). */
  topSuspicion: number | null;
  /** One plain line per flagged alliance, for a tooltip or the details list. */
  lines: string[];
};

const sideLabel = (alliance: string): string => (alliance === "blue" ? "Blue" : "Red");

export function flagSummary(marks: Pick<ScoutRescoutMarks, "flagged"> | undefined): FlagSummary {
  const flagged = marks?.flagged ?? [];
  const shares = flagged.map((f) => f.suspicion).filter((s): s is number => s !== null);
  return {
    count: flagged.length,
    topSuspicion: shares.length > 0 ? Math.max(...shares) : null,
    lines: flagged.map((f) => {
      const match = `${formatMatchIdLong(f.matchKey)} (${sideLabel(f.alliance)} alliance)`;
      const result = f.similarity !== null && f.required !== null ? `the re-scout matched ${f.similarity}% (needed ${f.required}%)` : "the re-scout check failed";
      return f.suspicion !== null ? `${match}: ${result}; this scout's share of the difference: ${f.suspicion}%` : `${match}: ${result}`;
    }),
  };
}
