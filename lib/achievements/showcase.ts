import { isRoleId, ROLES, type RoleId } from "@/lib/roles";

// SHOWCASE awards, first award "Best Scout" (T-046): an overall score of a scout's work in the program's CURRENT game, ranked inside the team. Pure logic: the settings
// (`teams/{teamId}/showcaseConfig/main`, written only by the server route, the same pattern as the achievement settings), who is eligible, the score and the viewer's own rank.
// Ranks are not public: a person is only ever handed THEIR OWN rank (`showcaseFor`). That is a display rule: the underlying numbers are readable by teammates in the browser
// like the Scout Accuracy page's, until the CS-open rules are closed (T-026).
//
// The score (the owner's inputs, 2026-12-05; the WEIGHTS are a proposal until the owner approves them, and an admin can change them):
//   Trial accuracy, Competitive accuracy, real-event accuracy (each a 0-100 average, scaled against the best eligible scout), practice sessions completed (Trial and
//   Competitive together) and real-event scouted forms (each scaled against the best eligible scout). An input nobody eligible has data for yet (the real-event ones before
//   competition) drops out and the others are renormalized, so the first version works in the off-season. A scout with fewer than `minSessions` completed practice sessions is
//   not ranked at all.

export type ShowcaseInput = "trialAccuracy" | "competitiveAccuracy" | "eventAccuracy" | "practiceSessions" | "eventForms";
export const SHOWCASE_INPUTS: readonly ShowcaseInput[] = ["trialAccuracy", "competitiveAccuracy", "eventAccuracy", "practiceSessions", "eventForms"];
export type ShowcaseWeights = Record<ShowcaseInput, number>;

export const SHOWCASE_INPUT_LABELS: Record<ShowcaseInput, string> = {
  trialAccuracy: "Trial accuracy",
  competitiveAccuracy: "Competitive accuracy",
  eventAccuracy: "Real-event accuracy",
  practiceSessions: "Practice sessions completed",
  eventForms: "Real-event matches scouted",
};

export const DEFAULT_SHOWCASE_WEIGHTS: ShowcaseWeights = { trialAccuracy: 15, competitiveAccuracy: 20, eventAccuracy: 15, practiceSessions: 25, eventForms: 25 };
export const SHOWCASE_LIMITS = { weightMax: 100, minSessionsMax: 50, uidMax: 128, listMax: 200, bonusMax: 50, recommendationsPerRecommender: 3, relatedGamesMax: 20 } as const;
/** Roles that may recommend a scout, until an admin changes the list (the owner's list, 2026-12-05). */
export const DEFAULT_RECOMMENDER_ROLES: RoleId[] = ["lead-strategist", "team-coach", "team-mentor"];
/** Points a recommended scout adds on top of the 0-100 score (a bonus, not only a tiebreaker). Given once, however many people recommend them. */
export const DEFAULT_RECOMMENDATION_BONUS = 10;

export type ShowcaseSettings = {
  version: number;
  /** Primary roles that may win. Default: Match Scout only. */
  eligibleRoles: RoleId[];
  /** Members who are eligible whatever their role, and members who are not whatever their role (not eligible wins). */
  includeUids: string[];
  excludeUids: string[];
  weights: ShowcaseWeights;
  /** Completed practice sessions (current game) before a scout is ranked at all. */
  minSessions: number;
  /** Who may recommend a scout (T-046): members with one of these primary roles, plus the listed members. */
  recommenderRoles: RoleId[];
  recommenderUids: string[];
  /** Points added to a recommended scout's score (0 leaves recommendations out of the score). */
  recommendationBonus: number;
  /** T-234: older games (season ids) whose PRACTICE counts toward Best Scout too, from the season's start. Default: none. */
  relatedGames: string[];
  updatedAt: number | null;
  updatedBy: string | null;
};

export const EMPTY_SHOWCASE_SETTINGS: ShowcaseSettings = {
  version: 0,
  eligibleRoles: ["match-scout"],
  includeUids: [],
  excludeUids: [],
  weights: DEFAULT_SHOWCASE_WEIGHTS,
  minSessions: 3,
  recommenderRoles: DEFAULT_RECOMMENDER_ROLES,
  recommenderUids: [],
  recommendationBonus: DEFAULT_RECOMMENDATION_BONUS,
  relatedGames: [],
  updatedAt: null,
  updatedBy: null,
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const uidList = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= SHOWCASE_LIMITS.uidMax))].slice(0, SHOWCASE_LIMITS.listMax) : [];

const gameList = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter(isSeasonId))].slice(0, SHOWCASE_LIMITS.relatedGamesMax) : []);

/** Lenient reader for the stored document: a bad part falls back to the default, never throws. */
export function parseShowcaseSettings(raw: unknown): ShowcaseSettings {
  if (!isRecord(raw)) return EMPTY_SHOWCASE_SETTINGS;
  const roles = Array.isArray(raw.eligibleRoles) ? [...new Set(raw.eligibleRoles.filter(isRoleId))] : null;
  const weightsRaw = isRecord(raw.weights) ? raw.weights : {};
  const weights = { ...DEFAULT_SHOWCASE_WEIGHTS };
  for (const input of SHOWCASE_INPUTS) {
    const w = weightsRaw[input];
    if (typeof w === "number" && Number.isFinite(w) && w >= 0 && w <= SHOWCASE_LIMITS.weightMax) weights[input] = w;
  }
  const min = raw.minSessions;
  const recRoles = Array.isArray(raw.recommenderRoles) ? [...new Set(raw.recommenderRoles.filter(isRoleId))] : null;
  const bonus = raw.recommendationBonus;
  return {
    version: typeof raw.version === "number" && Number.isInteger(raw.version) && raw.version >= 0 ? raw.version : 0,
    eligibleRoles: roles && roles.length > 0 ? roles : EMPTY_SHOWCASE_SETTINGS.eligibleRoles,
    includeUids: uidList(raw.includeUids),
    excludeUids: uidList(raw.excludeUids),
    weights,
    minSessions: typeof min === "number" && Number.isInteger(min) && min >= 0 && min <= SHOWCASE_LIMITS.minSessionsMax ? min : EMPTY_SHOWCASE_SETTINGS.minSessions,
    // An empty role list is allowed (an admin may name only members); a missing one (a document from before recommendations) takes the default.
    recommenderRoles: recRoles ?? EMPTY_SHOWCASE_SETTINGS.recommenderRoles,
    recommenderUids: uidList(raw.recommenderUids),
    recommendationBonus: typeof bonus === "number" && Number.isFinite(bonus) && bonus >= 0 && bonus <= SHOWCASE_LIMITS.bonusMax ? bonus : EMPTY_SHOWCASE_SETTINGS.recommendationBonus,
    relatedGames: gameList(raw.relatedGames),
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : null,
    updatedBy: typeof raw.updatedBy === "string" ? raw.updatedBy : null,
  };
}

export type ValidatedShowcase = {
  ok: true;
  eligibleRoles: RoleId[];
  includeUids: string[];
  excludeUids: string[];
  weights: ShowcaseWeights;
  minSessions: number;
  recommenderRoles: RoleId[];
  recommenderUids: string[];
  recommendationBonus: number;
  /** Left out of a submission (an older page): undefined, and the stored list is kept. */
  relatedGames?: string[];
};
export type ShowcaseFailure = { ok: false; code: string; error: string };
const fail = (code: string, error: string): ShowcaseFailure => ({ ok: false, code, error });

/** Strict validation of what an admin submits (the route calls this; nothing is stored that fails it). */
export function validateShowcaseInput(input: {
  eligibleRoles?: unknown;
  includeUids?: unknown;
  excludeUids?: unknown;
  weights?: unknown;
  minSessions?: unknown;
  recommenderRoles?: unknown;
  recommenderUids?: unknown;
  recommendationBonus?: unknown;
  relatedGames?: unknown;
}): ValidatedShowcase | ShowcaseFailure {
  if (!Array.isArray(input.eligibleRoles) || input.eligibleRoles.length === 0 || !input.eligibleRoles.every(isRoleId)) return fail("invalid_roles", "Pick at least one role that may win.");
  for (const [name, list] of [["include", input.includeUids], ["exclude", input.excludeUids]] as const) {
    if (!Array.isArray(list) || list.length > SHOWCASE_LIMITS.listMax || !list.every((u) => typeof u === "string" && u.length > 0 && u.length <= SHOWCASE_LIMITS.uidMax)) return fail(`invalid_${name}`, `The ${name} list is not valid.`);
  }
  if (!isRecord(input.weights)) return fail("invalid_weights", "The weights are not valid.");
  const weights = {} as ShowcaseWeights;
  for (const key of SHOWCASE_INPUTS) {
    const w = input.weights[key];
    if (typeof w !== "number" || !Number.isFinite(w) || w < 0 || w > SHOWCASE_LIMITS.weightMax) return fail("invalid_weights", `${SHOWCASE_INPUT_LABELS[key]}: a weight is a number from 0 to ${SHOWCASE_LIMITS.weightMax}.`);
    weights[key] = w;
  }
  if (SHOWCASE_INPUTS.every((k) => weights[k] === 0)) return fail("invalid_weights", "At least one weight must be above 0.");
  const min = input.minSessions;
  if (typeof min !== "number" || !Number.isInteger(min) || min < 0 || min > SHOWCASE_LIMITS.minSessionsMax) return fail("invalid_min_sessions", `Minimum sessions is a whole number from 0 to ${SHOWCASE_LIMITS.minSessionsMax}.`);
  // The recommendation fields are optional in a submission (an older client leaves them out): left out, they take the defaults.
  const recRoles = input.recommenderRoles === undefined ? DEFAULT_RECOMMENDER_ROLES : input.recommenderRoles;
  if (!Array.isArray(recRoles) || !recRoles.every(isRoleId)) return fail("invalid_recommender_roles", "The roles that can recommend are not valid.");
  const recUids = input.recommenderUids === undefined ? [] : input.recommenderUids;
  if (!Array.isArray(recUids) || recUids.length > SHOWCASE_LIMITS.listMax || !recUids.every((u) => typeof u === "string" && u.length > 0 && u.length <= SHOWCASE_LIMITS.uidMax)) {
    return fail("invalid_recommenders", "The list of people who can recommend is not valid.");
  }
  const bonus = input.recommendationBonus === undefined ? DEFAULT_RECOMMENDATION_BONUS : input.recommendationBonus;
  if (typeof bonus !== "number" || !Number.isFinite(bonus) || bonus < 0 || bonus > SHOWCASE_LIMITS.bonusMax) return fail("invalid_bonus", `The recommendation bonus is a number from 0 to ${SHOWCASE_LIMITS.bonusMax}.`);
  const related = input.relatedGames;
  if (related !== undefined && (!Array.isArray(related) || related.length > SHOWCASE_LIMITS.relatedGamesMax || !related.every(isSeasonId))) return fail("invalid_related_games", "The related games are not valid.");
  const exclude = new Set(input.excludeUids as string[]);
  return {
    ok: true,
    eligibleRoles: [...new Set(input.eligibleRoles as RoleId[])],
    includeUids: [...new Set(input.includeUids as string[])].filter((u) => !exclude.has(u)),
    excludeUids: [...exclude],
    weights,
    minSessions: min,
    recommenderRoles: [...new Set(recRoles as RoleId[])],
    recommenderUids: [...new Set(recUids as string[])],
    recommendationBonus: bonus,
    ...(related === undefined ? {} : { relatedGames: [...new Set(related as string[])] }),
  };
}

/** The roles an admin can pick from, in the app's order. */
export const SHOWCASE_ROLE_CHOICES: readonly { id: RoleId; label: string }[] = ROLES.map((r) => ({ id: r.id, label: r.label }));

// ---- eligibility ----

export type ShowcaseMember = { uid: string; primaryRole: RoleId };

/** Not-eligible wins over eligible; otherwise a listed member is eligible; otherwise the PRIMARY role decides (a secondary role never makes a lead eligible). */
export function isEligible(member: ShowcaseMember, settings: Pick<ShowcaseSettings, "eligibleRoles" | "includeUids" | "excludeUids">): boolean {
  if (settings.excludeUids.includes(member.uid)) return false;
  if (settings.includeUids.includes(member.uid)) return true;
  return settings.eligibleRoles.includes(member.primaryRole);
}

/** A member may recommend when their PRIMARY role is on the team's recommender list or they are named there. */
export function isRecommender(member: ShowcaseMember, settings: Pick<ShowcaseSettings, "recommenderRoles" | "recommenderUids">): boolean {
  return settings.recommenderUids.includes(member.uid) || settings.recommenderRoles.includes(member.primaryRole);
}

/** The members a recommender may pick: eligible to win, and not themselves. */
export function recommendableMembers(recommenderUid: string, members: readonly ShowcaseMember[], settings: ShowcaseSettings): ShowcaseMember[] {
  return members.filter((m) => m.uid !== recommenderUid && isEligible(m, settings));
}

// ---- the score ----

export type ShowcaseCandidate = {
  uid: string;
  trialAccuracy: number | null;
  competitiveAccuracy: number | null;
  eventAccuracy: number | null;
  /** Completed practice sessions of the current game, Trial and Competitive together. */
  practiceSessions: number;
  /** Real-event forms the scout completed (current game). */
  eventForms: number;
};

const valueOf = (c: ShowcaseCandidate, input: ShowcaseInput): number | null => (input === "practiceSessions" || input === "eventForms" ? (c[input] > 0 ? c[input] : null) : c[input]);

/**
 * Each input is scaled 0-100 against the best value among the scouts who are RANKED (a scout under the minimum never sets the bar); an input nobody has drops out and the remaining weights are renormalized; a scout with no value for an
 * input that others have scores 0 on it. The weighted score is 0-100; a `bonus` (the recommendation points, by uid) is added on top, so a recommended scout can pass 100. Only scouts with at least
 * `minSessions` completed practice sessions are scored (the rest get null, and a bonus never ranks a scout who is under the minimum).
 */
export function scoreCandidates(candidates: readonly ShowcaseCandidate[], weights: ShowcaseWeights, minSessions: number, bonus: ReadonlyMap<string, number> = new Map()): Map<string, number | null> {
  const best = new Map<ShowcaseInput, number>();
  for (const input of SHOWCASE_INPUTS) {
    const values = candidates.filter((c) => c.practiceSessions >= minSessions).map((c) => valueOf(c, input)).filter((v): v is number => v !== null && v > 0);
    if (values.length > 0 && weights[input] > 0) best.set(input, Math.max(...values));
  }
  const totalWeight = [...best.keys()].reduce((sum, input) => sum + weights[input], 0);
  const out = new Map<string, number | null>();
  for (const c of candidates) {
    if (c.practiceSessions < minSessions || totalWeight === 0) {
      out.set(c.uid, null);
      continue;
    }
    let score = 0;
    for (const [input, top] of best) score += ((valueOf(c, input) ?? 0) / top) * 100 * (weights[input] / totalWeight);
    out.set(c.uid, Math.round((score + (bonus.get(c.uid) ?? 0)) * 10) / 10);
  }
  return out;
}

/** The recommendation points by uid: each recommended, eligible scout gets the bonus ONCE, however many people recommended them. */
function bonusMap(recommended: ReadonlySet<string> | undefined, eligible: ReadonlySet<string>, settings: Pick<ShowcaseSettings, "recommendationBonus">): Map<string, number> {
  const out = new Map<string, number>();
  if (!recommended || settings.recommendationBonus <= 0) return out;
  for (const uid of recommended) if (eligible.has(uid)) out.set(uid, settings.recommendationBonus);
  return out;
}

export type ShowcaseStanding =
  | { status: "not-eligible" }
  | { status: "needs-sessions"; sessions: number; needed: number }
  /** `recommended` is set (true) only when a mentor's recommendation added the bonus to this score. */
  | { status: "ranked"; rank: number; of: number; score: number; recommended?: true };

/**
 * ONE person's standing, and only theirs: the caller passes the whole team's candidates (already restricted to the current game) and gets back nothing about anyone else
 * but how many are ranked. Ties share a rank (1, 2, 2, 4).
 */
export function showcaseFor(uid: string, members: readonly ShowcaseMember[], candidates: readonly ShowcaseCandidate[], settings: ShowcaseSettings, recommended?: ReadonlySet<string>): ShowcaseStanding {
  const me = members.find((m) => m.uid === uid);
  if (!me || !isEligible(me, settings)) return { status: "not-eligible" };
  const eligible = new Set(members.filter((m) => isEligible(m, settings)).map((m) => m.uid));
  const pool = candidates.filter((c) => eligible.has(c.uid));
  const mine = pool.find((c) => c.uid === uid) ?? { uid, trialAccuracy: null, competitiveAccuracy: null, eventAccuracy: null, practiceSessions: 0, eventForms: 0 };
  if (mine.practiceSessions < settings.minSessions) return { status: "needs-sessions", sessions: mine.practiceSessions, needed: settings.minSessions };
  const bonus = bonusMap(recommended, eligible, settings);
  const scores = scoreCandidates(pool.some((c) => c.uid === uid) ? pool : [...pool, mine], settings.weights, settings.minSessions, bonus);
  const score = scores.get(uid) ?? null;
  if (score === null) return { status: "needs-sessions", sessions: mine.practiceSessions, needed: settings.minSessions };
  const ranked = [...scores.values()].filter((s): s is number => s !== null);
  const standing = { status: "ranked" as const, rank: 1 + ranked.filter((s) => s > score).length, of: ranked.length, score };
  return bonus.has(uid) ? { ...standing, recommended: true } : standing;
}

/**
 * The team's top ranked scout(s) for the season-winner record (T-046): everyone who shares the highest score (a tie lists all of them so the admin picks), or null when nobody is
 * ranked yet. Only an admin's recording screen calls this; it returns no other scout's score.
 */
export function showcaseLeaders(members: readonly ShowcaseMember[], candidates: readonly ShowcaseCandidate[], settings: ShowcaseSettings, recommended?: ReadonlySet<string>): { uids: string[]; score: number } | null {
  const eligible = new Set(members.filter((m) => isEligible(m, settings)).map((m) => m.uid));
  const pool = candidates.filter((c) => eligible.has(c.uid));
  const scores = scoreCandidates(pool, settings.weights, settings.minSessions, bonusMap(recommended, eligible, settings));
  let top: number | null = null;
  for (const s of scores.values()) if (s !== null && (top === null || s > top)) top = s;
  if (top === null) return null;
  return { uids: [...scores].filter(([, s]) => s === top).map(([uid]) => uid), score: top };
}

/** One eligible scout's row in the staff standings (T-231). */
export type ShowcaseStandingRow =
  | { uid: string; status: "ranked"; rank: number; score: number; recommended: boolean }
  | { uid: string; status: "needs-sessions"; sessions: number; needed: number };

/**
 * T-231 (owner decision 2026-12-07): the full Best Scout standings, for staff only (admins, Team Coaches and Team Mentors; the page decides who sees it). Every eligible
 * member gets a row: the ranked ones first by rank (ties share a rank, as in `showcaseFor`), then those still short of the minimum sessions, most sessions first.
 */
export function showcaseStandings(members: readonly ShowcaseMember[], candidates: readonly ShowcaseCandidate[], settings: ShowcaseSettings, recommended?: ReadonlySet<string>): ShowcaseStandingRow[] {
  const eligibleMembers = members.filter((m) => isEligible(m, settings));
  const eligible = new Set(eligibleMembers.map((m) => m.uid));
  const byUid = new Map(candidates.filter((c) => eligible.has(c.uid)).map((c) => [c.uid, c]));
  const pool = eligibleMembers.map((m) => byUid.get(m.uid) ?? { uid: m.uid, trialAccuracy: null, competitiveAccuracy: null, eventAccuracy: null, practiceSessions: 0, eventForms: 0 });
  const bonus = bonusMap(recommended, eligible, settings);
  const scores = scoreCandidates(pool, settings.weights, settings.minSessions, bonus);
  const ranked: Extract<ShowcaseStandingRow, { status: "ranked" }>[] = [];
  const waiting: Extract<ShowcaseStandingRow, { status: "needs-sessions" }>[] = [];
  const all = [...scores.values()].filter((s): s is number => s !== null);
  for (const c of pool) {
    const score = c.practiceSessions >= settings.minSessions ? (scores.get(c.uid) ?? null) : null;
    if (score === null) waiting.push({ uid: c.uid, status: "needs-sessions", sessions: c.practiceSessions, needed: settings.minSessions });
    else ranked.push({ uid: c.uid, status: "ranked", rank: 1 + all.filter((s) => s > score).length, score, recommended: bonus.has(c.uid) });
  }
  ranked.sort((a, b) => a.rank - b.rank);
  waiting.sort((a, b) => b.sessions - a.sessions);
  return [...ranked, ...waiting];
}

// ---- recommendations and winners (stored by the server route only) ----

/** One recommendation: `recommenderUid` names `scoutUid` for the season's Best Scout (one document each, so deleting an account finds them by one field). */
export type ShowcaseRecommendation = { seasonId: string; recommenderUid: string; scoutUid: string };

/** A recorded season winner (the title outlives the season). `score` is what the admin saw when recording; it is informational. */
export type ShowcaseWinner = { seasonId: string; uid: string; score: number | null; recordedAt: number | null };

const SEASON_ID = /^[A-Za-z0-9_-]{1,40}$/;
export const isSeasonId = (v: unknown): v is string => typeof v === "string" && SEASON_ID.test(v);

export type ValidatedRecommendations = { ok: true; scoutUids: string[] } | ShowcaseFailure;

/** Up to `recommendationsPerRecommender` distinct scouts, none of them the recommender, each a string uid. An empty list clears the person's recommendations. */
export function validateRecommendationInput(recommenderUid: string, scoutUids: unknown): ValidatedRecommendations {
  if (!Array.isArray(scoutUids) || !scoutUids.every((u) => typeof u === "string" && u.length > 0 && u.length <= SHOWCASE_LIMITS.uidMax)) return fail("invalid_scouts", "Pick scouts from the list.");
  const unique = [...new Set(scoutUids as string[])];
  if (unique.length > SHOWCASE_LIMITS.recommendationsPerRecommender) return fail("too_many", `You can recommend up to ${SHOWCASE_LIMITS.recommendationsPerRecommender} scouts.`);
  if (unique.includes(recommenderUid)) return fail("self", "You cannot recommend yourself.");
  return { ok: true, scoutUids: unique };
}
