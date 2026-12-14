export type RoleId =
  | "match-scout"
  | "pit-scout"
  | "pit-team"
  | "drive-team"
  | "lead-scout"
  | "lead-strategist"
  | "team-coach"
  | "team-mentor"
  | "media"
  | "judge-awards"
  | "guest"
  | "test-account";

export type Role = {
  id: RoleId;
  label: string;
  /** Pill classes — same bg/text/border convention as components/ui/badge.tsx. */
  className: string;
};

// Fixed, distinct hues per role (not derived from the active theme's single
// accent) — the original themes (team red/gold, CompSocrates red) are warm,
// so role colors need to read as distinct from the theme *and* from each
// other, not a tint of it.
export const ROLES: Role[] = [
  { id: "match-scout", label: "Match Scout", className: "bg-sky-500/15 text-sky-300 border border-sky-400/30" },
  { id: "pit-scout", label: "Pit Scout", className: "bg-violet-500/15 text-violet-300 border border-violet-400/30" },
  { id: "pit-team", label: "Pit Team", className: "bg-fuchsia-500/15 text-fuchsia-300 border border-fuchsia-400/30" },
  { id: "drive-team", label: "Drive Team", className: "bg-emerald-500/15 text-emerald-300 border border-emerald-400/30" },
  { id: "lead-scout", label: "Lead Scout", className: "bg-amber-500/15 text-amber-300 border border-amber-400/30" },
  {
    id: "lead-strategist",
    label: "Lead Strategist",
    className: "bg-orange-500/15 text-orange-300 border border-orange-400/30",
  },
  { id: "team-coach", label: "Team Coach", className: "bg-cyan-500/15 text-cyan-300 border border-cyan-400/30" },
  { id: "team-mentor", label: "Team Mentor", className: "bg-teal-500/15 text-teal-300 border border-teal-400/30" },
  { id: "media", label: "Media", className: "bg-pink-500/15 text-pink-300 border border-pink-400/30" },
  { id: "judge-awards", label: "Judge Awards", className: "bg-lime-500/15 text-lime-300 border border-lime-400/30" },
  // T-048: a visitor's practice-only account. It reaches Practice Scouting and the Guest Scout Accuracy page and nothing else (see ROLE_DEFAULT_OPEN_RESTRICTIONS in lib/page-access/pages.ts).
  { id: "guest", label: "Guest Scout", className: "bg-slate-500/15 text-slate-300 border border-slate-400/30" },
  // T-268 (owner decision 2026-12-11): a label for the team's test accounts, nothing more for now. It has a Match Scout's open pages and no restricted page by
  // default; its own permissions (full access with data kept out of real analytics) come in a later release.
  { id: "test-account", label: "Test Account", className: "bg-rose-500/15 text-rose-300 border border-rose-400/30" },
];

export const DEFAULT_ROLE_ID: RoleId = "match-scout";

export function getRole(id: string): Role {
  return ROLES.find((r) => r.id === id) ?? ROLES[0];
}

const ROLE_IDS: readonly string[] = ROLES.map((r) => r.id);

/**
 * The roles that carry a Team Coach's permissions (T-049, owner decision 2026-12-05: a Team Mentor has no permission differences from a Team Coach).
 * Every permission list that names `team-coach` (page access defaults, the Pick List and Judge Book editors, the dashboard) names the mentor beside it;
 * firestore.rules spells the same pair out. Neither role is an admin: only the legacy `coach` VALUE counts as an admin to the rules.
 */
export const COACH_LEVEL_ROLE_IDS: readonly RoleId[] = ["team-coach", "team-mentor"];

/**
 * T-221 (owner decision 2026-12-07): an admin may take ONE Team Mentor's Team Coach powers away (Admin Panel > Page Access, per person; stored as
 * `memberOverrides.<uid>.coachPowers: false`). Without them the mentor has exactly a Match Scout's powers: every Team Mentor role is read as
 * Match Scout, the other roles stay. `coachPowers` true (the default) returns the person unchanged. firestore.rules' `myRoleList` and
 * `ftc_myRoleList` are the twins of this.
 */
export function withCoachPowers<T extends { primaryRole?: RoleId; secondaryRoles?: readonly RoleId[] }>(input: T, coachPowers: boolean): T {
  // T-288 (owner decision 2026-12-13): a Test Account has everything a Team Coach has, so its powers read as Team Coach too. firestore.rules' role lists do the same.
  const person = withTestAccountPowers(input);
  const secondary = person.secondaryRoles ?? [];
  if (coachPowers || (person.primaryRole !== "team-mentor" && !secondary.includes("team-mentor"))) return person;
  const swap = (r: RoleId): RoleId => (r === "team-mentor" ? "match-scout" : r);
  const primaryRole = person.primaryRole === undefined ? undefined : swap(person.primaryRole);
  return { ...person, primaryRole, secondaryRoles: [...new Set(secondary.map(swap))].filter((r) => r !== primaryRole) };
}

/** T-288: the role that tries the app: every page but the Admin Panel, a Team Coach's powers, and everything it saves marked as test data. */
export const TEST_ACCOUNT_ROLE: RoleId = "test-account";

/** True when the person holds the Test Account role (primary or secondary). */
export const isTestAccount = (person: { primaryRole?: RoleId | null; secondaryRoles?: readonly RoleId[] | null } | null | undefined): boolean =>
  !!person && (person.primaryRole === TEST_ACCOUNT_ROLE || (person.secondaryRoles ?? []).includes(TEST_ACCOUNT_ROLE));

/** T-288: a Test Account also holds Team Coach (as a secondary role, for powers only: never written back). */
function withTestAccountPowers<T extends { primaryRole?: RoleId; secondaryRoles?: readonly RoleId[] }>(person: T): T {
  if (!isTestAccount(person) || person.primaryRole === "team-coach" || (person.secondaryRoles ?? []).includes("team-coach")) return person;
  return { ...person, secondaryRoles: [...(person.secondaryRoles ?? []), "team-coach"] };
}

/** True for one of the eleven canonical role ids. */
export function isRoleId(value: unknown): value is RoleId {
  return typeof value === "string" && ROLE_IDS.includes(value);
}

/**
 * CS `normalizeLegacyRole` (app/utils/roles.ts): the canonical ids (nine from CS plus Team Mentor and Guest Scout) pass through; the legacy values CS data still
 * holds (`coach`, `scout`, `lead_scout`, `lead_strategist`, `pit_scout`, `judge_awards`) map to their canonical id;
 * anything else is a Match Scout.
 */
export function normalizeLegacyRole(role: string | null | undefined): RoleId {
  const safe = (role || "").trim().toLowerCase();
  if (isRoleId(safe)) return safe;
  if (safe === "coach") return "team-coach";
  if (safe === "scout") return "match-scout";
  if (safe === "lead_scout") return "lead-scout";
  if (safe === "lead_strategist") return "lead-strategist";
  if (safe === "pit_scout") return "pit-scout";
  if (safe === "judge_awards" || safe === "judgeawards") return "judge-awards";
  return "match-scout";
}

/** Roles in canonical order (the order of `ROLES`), de-duplicated. */
export function sortRolesCanonical(roles: Iterable<RoleId>): RoleId[] {
  const set = new Set(roles);
  return ROLES.map((r) => r.id).filter((id) => set.has(id));
}
