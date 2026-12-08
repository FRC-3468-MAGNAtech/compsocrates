import type { PracticeSession } from "@/lib/practice-sessions";
import type { ScoutEntry } from "@/lib/scout-entries";
import type { TeamMember } from "@/lib/team-members";

/**
 * T-048: Guest Scouting. A guest is an ordinary account whose primary role is `guest`; its practice sessions are kept out of the team's numbers (derived here, nothing is stored on a
 * session) and listed on their own page, grouped by the NAME the visitor typed when they started (one shared account can serve many visitors). Pure.
 */
export const isGuestMember = (member: Pick<TeamMember, "primaryRole">): boolean => member.primaryRole === "guest";

/**
 * T-218: My Scouting ranks the person against the team WITHOUT guest accounts, as Scout Accuracy does, so the two pages give the same rank. A guest account (only if an
 * admin opened My Scouting to guests) keeps every account's data, so its own data is still there.
 */
export const myScoutingGuestScope = (viewer: Pick<TeamMember, "primaryRole"> | null | undefined): "include" | "exclude" => (viewer && isGuestMember(viewer) ? "include" : "exclude");

export type GuestSplit ={ members: TeamMember[]; sessions: PracticeSession[]; entries: ScoutEntry[] };

/** The team's data without the guest accounts' (`team`) and the guest accounts' own (`guests`). A row whose uid is not on the roster belongs to the team side, as before. */
export function splitGuests(members: TeamMember[], sessions: PracticeSession[], entries: ScoutEntry[]): { team: GuestSplit; guests: GuestSplit } {
  const guestUids = new Set(members.filter(isGuestMember).map((m) => m.uid));
  if (guestUids.size === 0) return { team: { members, sessions, entries }, guests: { members: [], sessions: [], entries: [] } };
  return {
    team: { members: members.filter((m) => !guestUids.has(m.uid)), sessions: sessions.filter((s) => !guestUids.has(s.uid)), entries: entries.filter((e) => !guestUids.has(e.uid)) },
    guests: { members: members.filter((m) => guestUids.has(m.uid)), sessions: sessions.filter((s) => guestUids.has(s.uid)), entries: entries.filter((e) => guestUids.has(e.uid)) },
  };
}

/** A typed name as one person: trimmed, spaces collapsed, case ignored. Two visitors who type the same name are one person (the page says so). */
export const guestKey = (name: string): string => name.replace(/\s+/g, " ").trim().toLocaleLowerCase();

/** What is stored as the typed name: one line, no control characters, at most 40 characters. Empty means the visitor has not typed one. */
export function cleanGuestName(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
}

export type GuestRow = { key: string; name: string; sessions: number; accuracy: number | null };

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * The guest leaderboard for one practice mode and one game: completed solo sessions of guest accounts, grouped by typed name. Accuracy is the average of the sessions that count
 * (not excluded, with a numeric accuracy; never a 0 for a missing one), exactly the rule Scout Accuracy uses. Best first; a guest with no accuracy yet goes last; ties by sessions, then name.
 * The shown name is the one typed most recently.
 */
export function guestLeaderboard(guestSessions: readonly PracticeSession[], opts: { mode: "trial" | "competitive"; seasonId: string | null }): GuestRow[] {
  const groups = new Map<string, { latest: PracticeSession; all: PracticeSession[] }>();
  for (const s of guestSessions) {
    if (s.kind !== "solo" || s.csLive || s.mode !== opts.mode || s.status !== "completed") continue;
    if (opts.seasonId && s.seasonId !== opts.seasonId) continue;
    const key = guestKey(s.scoutName);
    if (!key) continue;
    const g = groups.get(key);
    if (!g) groups.set(key, { latest: s, all: [s] });
    else {
      g.all.push(s);
      if ((s.finishedAt ?? "") > (g.latest.finishedAt ?? "")) g.latest = s;
    }
  }
  const rows: GuestRow[] = [...groups.entries()].map(([key, g]) => {
    const counted = g.all.filter((s) => !s.excluded && typeof s.accuracy === "number").map((s) => s.accuracy as number);
    return { key, name: g.latest.scoutName.replace(/\s+/g, " ").trim(), sessions: g.all.length, accuracy: counted.length > 0 ? mean(counted) : null };
  });
  return rows.sort((a, b) => (b.accuracy ?? -1) - (a.accuracy ?? -1) || b.sessions - a.sessions || a.name.localeCompare(b.name));
}
