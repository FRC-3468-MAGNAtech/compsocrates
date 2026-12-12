import { isProgramId, type ProgramId } from "@/config/programs/types";
import { programPath } from "@/lib/firebase/paths";
import { membershipKey, nameSnapshot, pointerOf, readMembership } from "@/lib/memberships/model";
import type { RecapPart, RecapStat } from "@/lib/recap/model";
import type { Data, DeletionStore, StoredDoc } from "@/lib/server/account-deletion/ports";

/**
 * T-199 option 2 (the owner chose it 2026-12-08: "whatever is ideal"): sharing a recap as an OWNER-KEPT COPY.
 *
 *   <program>/recapShares/{shareId}   (server only)  { teamId, ownerUid, ownerName, gameId, gameName, parts, excluded, sharedWithUids, linkEnabled, linkToken,
 *                                                       createdAt, updatedAt }
 *
 * The parts are what the OWNER'S browser computed (the same numbers the owner sees), minus the parts the owner left out. The owner's browser sends a fresh copy
 * when their recap is computed and the stored copy is more than 30 minutes old ("live" to 30 minutes, the owner's answer). A viewer reads the copy through this
 * route only: a named teammate, or any signed-in member of the owner's team holding the link while it is on (option (i)). Both must still be on the team. There
 * is no reshare: the viewer's page has no share control, and only the owner can change a share. Stop deletes it; New link makes the old link stop at once.
 * No viewer ever reads the owner's entries, sessions, forms or Judge Book.
 */
export const SHARES = "recapShares";
export const STALE_MS = 30 * 60 * 1000;
const MAX_PARTS = 40;
const MAX_STATS = 12;
const MAX_ITEMS = 60;
const MAX_TEXT = 300;
const MAX_VIEWERS = 200;

export type Result = { status: number; body: Record<string, unknown> };
const ok = (body: Record<string, unknown> = {}): Result => ({ status: 200, body: { ok: true, ...body } });
export const shareFail = (status: number, code: string, error: string): Result => ({ status, body: { ok: false, code, error } });

export type ShareDoc = {
  teamId: string;
  ownerUid: string;
  ownerName: string;
  gameId: string;
  gameName: string;
  parts: RecapPart[];
  excluded: string[];
  sharedWithUids: string[];
  linkEnabled: boolean;
  linkToken: string;
  createdAt: number;
  updatedAt: number;
};

const str = (v: unknown, max = MAX_TEXT) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const cleanId = (v: unknown) => {
  const s = str(v, 200);
  return s === "" || s.includes("/") ? "" : s;
};
const KINDS = new Set(["event", "scouting", "practice", "form", "judging", "awards"]);
const UNITS = new Set(["count", "percent", "days"]);

/** The recap parts the owner's browser sent, kept only when they have the model's shape (plain text and numbers, bounded). Null when anything is off. */
export function cleanParts(v: unknown): RecapPart[] | null {
  if (!Array.isArray(v) || v.length > MAX_PARTS) return null;
  const out: RecapPart[] = [];
  for (const raw of v) {
    const p = (raw ?? {}) as Data;
    const id = str(p.id, 120);
    if (id === "" || !KINDS.has(p.kind as string) || !Array.isArray(p.stats) || p.stats.length > MAX_STATS) return null;
    const stats: RecapStat[] = [];
    for (const s of p.stats as Data[]) {
      const sid = str(s?.id, 120);
      if (sid === "" || typeof s.value !== "number" || !Number.isFinite(s.value) || !UNITS.has(s.unit as string)) return null;
      stats.push({ id: sid, label: str(s.label), value: s.value, unit: s.unit as RecapStat["unit"] });
    }
    const part: RecapPart = { id, kind: p.kind as RecapPart["kind"], title: str(p.title), headline: str(p.headline), stats };
    if (p.items !== undefined) {
      if (!Array.isArray(p.items) || p.items.length > MAX_ITEMS) return null;
      part.items = (p.items as unknown[]).map((x) => str(x)).filter((x) => x !== "");
    }
    out.push(part);
  }
  return out;
}

export function parseShare(data: Data | undefined): ShareDoc | null {
  if (!data || typeof data.ownerUid !== "string" || typeof data.teamId !== "string") return null;
  return {
    teamId: data.teamId,
    ownerUid: data.ownerUid,
    ownerName: typeof data.ownerName === "string" ? data.ownerName : "",
    gameId: typeof data.gameId === "string" ? data.gameId : "",
    gameName: typeof data.gameName === "string" ? data.gameName : "",
    parts: cleanParts(data.parts) ?? [],
    excluded: strList(data.excluded),
    sharedWithUids: strList(data.sharedWithUids),
    linkEnabled: data.linkEnabled === true,
    linkToken: typeof data.linkToken === "string" ? data.linkToken : "",
    createdAt: typeof data.createdAt === "number" ? data.createdAt : 0,
    updatedAt: typeof data.updatedAt === "number" ? data.updatedAt : 0,
  };
}

const withoutExcluded = (parts: readonly RecapPart[], excluded: readonly string[]) => parts.filter((p) => !excluded.includes(p.id));

export type ShareEnv = {
  store: DeletionStore;
  nowMs: number;
  /** 128 random bits, url-safe (a share id or a link token). */
  newId: () => string;
  rateLimit: (key: string, limit: number) => Promise<boolean>;
};
export type ShareCaller = { uid: string; name: string };

/** Is `uid` an active member of the team (its pointer, or an active membership)? */
export async function onTeam(store: DeletionStore, program: ProgramId, teamId: string, uid: string, userDoc?: Data | null): Promise<boolean> {
  const user = userDoc !== undefined ? userDoc : ((await store.get(`${programPath(program, "users")}/${uid}`))?.data ?? null);
  if (pointerOf(user) === teamId) return true;
  const key = membershipKey(teamId, uid);
  if (!key.ok) return false;
  const m = readMembership((await store.get(`${programPath(program, "memberships")}/${key.id}`))?.data);
  return !!m && m.status === "active" && m.teamId === teamId && m.uid === uid;
}

async function ownShare(store: DeletionStore, program: ProgramId, teamId: string, ownerUid: string, gameId: string): Promise<StoredDoc | null> {
  const docs = await store.query({ path: programPath(program, SHARES), where: [{ field: "ownerUid", op: "==", value: ownerUid }, { field: "gameId", op: "==", value: gameId }], limit: 5 });
  return docs.find((d) => d.data.teamId === teamId) ?? null;
}

/** What the owner's dialog shows (never the parts: the owner has them). */
const ownerView = (id: string, s: ShareDoc) => ({ id, excluded: s.excluded, sharedWithUids: s.sharedWithUids, linkEnabled: s.linkEnabled, linkToken: s.linkEnabled ? s.linkToken : null, updatedAt: s.updatedAt });

/**
 * `POST /api/recap/share { program, teamId, action, ... }`:
 *   get { gameId }                                       the owner's share of that game (or null)
 *   save { gameId, gameName, parts, excluded, sharedWithUids, linkEnabled }   create or change it (the owner's fresh copy)
 *   refresh { gameId, parts }                            store a fresh copy when the stored one is over 30 minutes old (one read, at most one write)
 *   new-link { gameId }                                  a new link token (the old link stops at once)
 *   stop { gameId }                                      delete the share
 *   shared-with-me                                       shares naming the caller on this team: id, owner name, game name, when
 *   view { id, token? }                                  a shared recap, for a named viewer or a team member with the link
 */
export async function handleRecapShare(env: ShareEnv, caller: ShareCaller | null, body: Data): Promise<Result> {
  if (!caller) return shareFail(401, "not_signed_in", "Not signed in.");
  if (!isProgramId(body.program)) return shareFail(400, "program_required", "Missing program.");
  const program = body.program;
  const action = str(body.action, 40);
  if (!(await env.rateLimit(`recap-share_${caller.uid}`, action === "refresh" || action === "view" || action === "shared-with-me" ? 600 : 120))) return shareFail(429, "rate_limited", "Too many requests. Try again in a while.");
  const { store } = env;
  if (action === "view") {
    const id = cleanId(body.id);
    const doc = id ? await store.get(`${programPath(program, SHARES)}/${id}`) : null;
    const s = parseShare(doc?.data);
    const NOT_SHARED = shareFail(404, "not_shared", "This recap isn't shared with you, or sharing has stopped.");
    if (!s) return NOT_SHARED;
    const named = s.sharedWithUids.includes(caller.uid);
    const token = str(body.token, 100);
    const byLink = s.linkEnabled && s.linkToken !== "" && token === s.linkToken;
    if (s.ownerUid !== caller.uid && !named && !byLink) return NOT_SHARED;
    // The viewer must be on the SHARE's team (their current team may be another one), and so must the owner: leaving the team ends a share.
    if (!(await onTeam(store, program, s.teamId, caller.uid))) return shareFail(403, "not_on_team", "You are not on this team.");
    if (s.ownerUid !== caller.uid && !(await onTeam(store, program, s.teamId, s.ownerUid))) return NOT_SHARED;
    return ok({ share: { ownerUid: s.ownerUid, ownerName: s.ownerName, gameName: s.gameName, parts: s.parts, updatedAt: s.updatedAt } });
  }

  const teamId = cleanId(body.teamId);
  if (teamId === "") return shareFail(400, "invalid_team", "That team id is not valid.");
  const me = (await store.get(`${programPath(program, "users")}/${caller.uid}`))?.data ?? null;
  if (!(await onTeam(store, program, teamId, caller.uid, me))) return shareFail(403, "not_on_team", "You are not on this team.");
  // The name a viewer sees: the profile name on the user document (never an email), else the sign-in name.
  const ownerName = nameSnapshot(program, me) || caller.name;
  const coll = programPath(program, SHARES);

  if (action === "shared-with-me") {
    const docs = await store.query({ path: coll, where: [{ field: "sharedWithUids", op: "array-contains", value: caller.uid }], limit: 100 });
    const shares = docs
      .map((d) => ({ id: d.id, s: parseShare(d.data) }))
      .filter((x): x is { id: string; s: ShareDoc } => x.s !== null && x.s.teamId === teamId && x.s.ownerUid !== caller.uid)
      .map(({ id, s }) => ({ id, ownerUid: s.ownerUid, ownerName: s.ownerName, gameName: s.gameName, updatedAt: s.updatedAt }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return ok({ shares });
  }

  const gameId = cleanId(body.gameId);
  if (gameId === "") return shareFail(400, "bad_request", "Missing game.");
  const existing = await ownShare(store, program, teamId, caller.uid, gameId);
  const current = parseShare(existing?.data);

  if (action === "get") return ok({ share: existing && current ? ownerView(existing.id, current) : null });

  if (action === "stop") {
    if (existing) await store.commit([{ kind: "delete", path: existing.path }]);
    return ok({ stopped: existing !== null });
  }

  if (action === "new-link") {
    if (!existing || !current) return shareFail(404, "not_shared", "This recap isn't shared.");
    const linkToken = env.newId();
    await store.commit([{ kind: "update", path: existing.path, data: { linkToken, linkEnabled: true } }]);
    return ok({ share: ownerView(existing.id, { ...current, linkToken, linkEnabled: true }) });
  }

  if (action === "refresh") {
    if (!existing || !current) return ok({ refreshed: false });
    if (env.nowMs - current.updatedAt < STALE_MS) return ok({ refreshed: false });
    const parts = cleanParts(body.parts);
    if (!parts) return shareFail(400, "bad_parts", "The recap could not be read.");
    await store.commit([{ kind: "update", path: existing.path, data: { parts: withoutExcluded(parts, current.excluded), ownerName, updatedAt: env.nowMs } }]);
    return ok({ refreshed: true });
  }

  if (action === "save") {
    const parts = cleanParts(body.parts);
    if (!parts) return shareFail(400, "bad_parts", "The recap could not be read.");
    const excluded = strList(body.excluded).filter((x) => parts.some((p) => p.id === x));
    if (withoutExcluded(parts, excluded).length === 0) return shareFail(400, "nothing_shared", "Choose at least one part to share.");
    const viewers = [...new Set(strList(body.sharedWithUids))].filter((u) => u !== caller.uid);
    if (viewers.length > MAX_VIEWERS) return shareFail(400, "too_many", "Too many people.");
    for (const v of viewers) {
      if (!cleanId(v) || !(await onTeam(store, program, teamId, v))) return shareFail(400, "not_on_team", "Everyone you share with must be on your team.");
    }
    const linkEnabled = body.linkEnabled === true;
    if (viewers.length === 0 && !linkEnabled) return shareFail(400, "nobody", "Choose teammates or turn on the link.");
    const id = existing?.id ?? env.newId();
    const doc = {
      teamId,
      ownerUid: caller.uid,
      ownerName,
      gameId,
      gameName: str(body.gameName, 120) || current?.gameName || gameId,
      parts: withoutExcluded(parts, excluded),
      excluded,
      sharedWithUids: viewers,
      linkEnabled,
      linkToken: current?.linkToken || env.newId(),
      createdAt: current?.createdAt || env.nowMs,
      updatedAt: env.nowMs,
    };
    await store.commit([{ kind: "set", path: `${coll}/${id}`, data: doc }]);
    return ok({ share: ownerView(id, doc) });
  }

  return shareFail(400, "bad_request", "Unknown action.");
}

