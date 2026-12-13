// T-290: one robot's share of something its alliance scores together (a game's hive tips), from what each robot was seen putting in. Pure.
//
// The alliance value (how many tips) is recorded by one scout per alliance; each robot's contribution (balls launched into the hive) by its own scout. A robot's
// share = alliance value × its contribution ÷ the alliance's contribution. When the partner was not scouted, the robot's contribution is divided by the event's
// rate (contribution per unit, from the alliances where every robot was scouted), capped at the alliance value. Nothing to go on: no share.

export type ShareRobot = {
  teamNumber: number;
  /** What this robot put in (balls), or null when it was not scouted. */
  contribution: number | null;
};

export type ShareAlliance = {
  /** The alliance's recorded value (tips), or null when no scout recorded it. */
  value: number | null;
  robots: readonly ShareRobot[];
};

const isNum = (v: number | null): v is number => v !== null && Number.isFinite(v) && v >= 0;

/** Contribution per unit (balls per tip) over the alliances where every robot was scouted and the alliance scored; null when there are none. */
export function contributionRate(alliances: readonly ShareAlliance[]): number | null {
  let contribution = 0;
  let value = 0;
  for (const a of alliances) {
    if (!isNum(a.value) || a.value <= 0 || a.robots.length === 0 || !a.robots.every((r) => isNum(r.contribution))) continue;
    const sum = a.robots.reduce((s, r) => s + (r.contribution ?? 0), 0);
    if (sum <= 0) continue;
    contribution += sum;
    value += a.value;
  }
  return value > 0 ? contribution / value : null;
}

/** Each scouted robot's share of the alliance value. A robot left out of the map has no share for this alliance (not scouted, or nothing to go on). */
export function allianceShares(alliance: ShareAlliance, rate: number | null): Map<number, number> {
  const out = new Map<number, number>();
  if (!isNum(alliance.value)) return out;
  const value = alliance.value;
  const scouted = alliance.robots.filter((r) => isNum(r.contribution));
  if (scouted.length === 0) return out;
  const everyone = scouted.length === alliance.robots.length;
  const sum = scouted.reduce((s, r) => s + (r.contribution ?? 0), 0);
  for (const r of scouted) {
    const own = r.contribution ?? 0;
    if (value === 0) out.set(r.teamNumber, 0);
    else if (everyone) out.set(r.teamNumber, sum > 0 ? (value * own) / sum : value / alliance.robots.length);
    else if (rate !== null && rate > 0) out.set(r.teamNumber, Math.min(value, own / rate));
  }
  return out;
}

// --- per team, from scouted entries -------------------------------------------------------------------------------------------------------------------

/** What the share stats need of an entry. */
export type ShareEntry = {
  teamNumber: number;
  eventCode: string;
  matchType: string;
  matchNumber: number;
  sessionId: string | null;
  submittedAt: string;
  values: Record<string, unknown>;
};

/** The teams on an entry's alliance (its own team included), from the official schedule; null when the match is not known. */
export type PartnersOf = (entry: Pick<ShareEntry, "eventCode" | "matchType" | "matchNumber" | "teamNumber">) => readonly number[] | null;

/** A `PartnersOf` from official matches (red and blue team lists). */
export function partnersFromMatches(matches: readonly { eventCode: string; matchType: string; matchNumber: number; red: { teams: readonly number[] }; blue: { teams: readonly number[] } }[]): PartnersOf {
  const byMatch = new Map<string, { red: readonly number[]; blue: readonly number[] }>();
  for (const m of matches) byMatch.set(`${m.eventCode}|${m.matchType}|${m.matchNumber}`, { red: m.red.teams, blue: m.blue.teams });
  return (e) => {
    const m = byMatch.get(`${e.eventCode}|${e.matchType}|${e.matchNumber}`);
    if (!m) return null;
    return m.red.includes(e.teamNumber) ? m.red : m.blue.includes(e.teamNumber) ? m.blue : null;
  };
}

export type ShareSpec = { key: string; contribution: (values: Record<string, unknown>) => number | null };

/** A team's share of one objective over the alliances it has a share in: mean and highest share, how many, and the alliance's mean value in those alliances. */
export type TeamShare = { avg: number; high: number; matches: number; allianceAvg: number };

const asNumber = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

type Group<E extends ShareEntry> = { teams: readonly number[]; entries: E[] };

/** The alliances in `entries`: a practice session is one alliance (its robots), a live match the alliance the schedule puts the entry's team on (unknown: left out). */
function groupAlliances<E extends ShareEntry>(entries: readonly E[], partnersOf: PartnersOf): Group<E>[] {
  const groups = new Map<string, Group<E>>();
  for (const e of entries) {
    let key: string;
    let teams: readonly number[];
    if (e.sessionId) {
      key = `s:${e.sessionId}`;
      teams = [];
    } else {
      const partners = partnersOf(e);
      if (!partners) continue;
      teams = [...partners].sort((a, b) => a - b);
      key = `m:${e.eventCode}|${e.matchType}|${e.matchNumber}|${teams.join(",")}`;
    }
    const g = groups.get(key) ?? { teams, entries: [] };
    g.entries.push(e);
    groups.set(key, g);
  }
  return [...groups.values()];
}

/** One alliance's value and robots for a spec: the value is the recorded one (the highest when two entries hold it); a robot's contribution is its latest entry's. */
function allianceFor(g: Group<ShareEntry>, spec: ShareSpec): ShareAlliance {
  const latest = new Map<number, ShareEntry>();
  for (const e of g.entries) {
    const cur = latest.get(e.teamNumber);
    if (!cur || e.submittedAt > cur.submittedAt) latest.set(e.teamNumber, e);
  }
  const teams = g.teams.length > 0 ? g.teams : [...latest.keys()].sort((a, b) => a - b);
  const recorded = g.entries.map((e) => asNumber(e.values[spec.key])).filter((v): v is number => v !== null);
  return {
    value: recorded.length > 0 ? Math.max(...recorded) : null,
    robots: teams.map((teamNumber) => {
      const e = latest.get(teamNumber);
      return { teamNumber, contribution: e ? spec.contribution(e.values) : null };
    }),
  };
}

/** Each team's share of every split alliance objective (spec.key), per alliance it played on (`groupAlliances`, `allianceFor`). Teams without any share are left out. */
export function teamShares(entries: readonly ShareEntry[], specs: readonly ShareSpec[], partnersOf: PartnersOf): Map<number, Record<string, TeamShare>> {
  const groups = groupAlliances(entries, partnersOf);
  const perTeam = new Map<number, Record<string, { shares: number[]; values: number[] }>>();
  for (const spec of specs) {
    const alliances = groups.map((g) => allianceFor(g, spec));
    const rate = contributionRate(alliances);
    for (const a of alliances) {
      for (const [team, share] of allianceShares(a, rate)) {
        const rec = perTeam.get(team) ?? {};
        const slot = (rec[spec.key] ??= { shares: [], values: [] });
        slot.shares.push(share);
        slot.values.push(a.value ?? 0);
        perTeam.set(team, rec);
      }
    }
  }

  const avg = (xs: number[]) => xs.reduce((s, v) => s + v, 0) / xs.length;
  const out = new Map<number, Record<string, TeamShare>>();
  for (const [team, rec] of perTeam) {
    out.set(team, Object.fromEntries(Object.entries(rec).map(([k, { shares, values }]) => [k, { avg: avg(shares), high: Math.max(...shares), matches: shares.length, allianceAvg: avg(values) }])));
  }
  return out;
}

/** One entry's share of one objective, and the alliance value it is a share of. */
export type EntryShare = { share: number; allianceValue: number };

/**
 * T-357: every entry's share of each objective (the alliance part of its robot score), keyed by entry id, then spec key. Every entry of a team in an alliance
 * gets that team's share. With `evenSplit`, an alliance whose value is known but where no robot's contribution is (nothing to go on, such as older entries) is
 * split evenly between its robots. An entry left out of a spec has no share there (its alliance unknown, or a partner not scouted and no event rate).
 */
export function entryShares<E extends ShareEntry & { id: string }>(
  entries: readonly E[],
  specs: readonly ShareSpec[],
  partnersOf: PartnersOf,
  options: { evenSplit?: boolean } = {}
): Map<string, Record<string, EntryShare>> {
  const groups = groupAlliances(entries, partnersOf);
  const out = new Map<string, Record<string, EntryShare>>();
  for (const spec of specs) {
    const alliances = groups.map((g) => allianceFor(g, spec));
    const rate = contributionRate(alliances);
    groups.forEach((g, i) => {
      const a = alliances[i];
      if (a.value === null || !Number.isFinite(a.value) || a.value < 0) return;
      const value = a.value;
      const shares = allianceShares(a, rate);
      if (options.evenSplit && shares.size === 0 && a.robots.length > 0 && a.robots.every((r) => r.contribution === null)) {
        for (const r of a.robots) shares.set(r.teamNumber, value / a.robots.length);
      }
      for (const e of g.entries) {
        const share = shares.get(e.teamNumber);
        if (share === undefined) continue;
        const rec = out.get(e.id) ?? {};
        rec[spec.key] = { share, allianceValue: value };
        out.set(e.id, rec);
      }
    });
  }
  return out;
}
