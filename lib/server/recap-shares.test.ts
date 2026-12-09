import { describe, expect, it } from "vitest";
import { programPath } from "@/lib/firebase/paths";
import type { RecapPart } from "@/lib/recap/model";
import { FakeStore } from "@/lib/server/account-deletion/test-support";
import { cleanParts, handleRecapShare, SHARES, STALE_MS, type ShareEnv } from "@/lib/server/recap-shares";

// T-199 option 2: the owner keeps a copy of the recap parts they chose; named teammates or team members with the link read it through the server.
const NOW = 1_700_000_000_000;
const frc = (n: string) => programPath("frc", n);
const OWNER = { uid: "uid-ada", name: "token name" };
const BOB = { uid: "uid-bob", name: "Bob" };
const CAT = { uid: "uid-cat", name: "Cat" };
const OUTSIDER = { uid: "uid-out", name: "Out" };

const PARTS: RecapPart[] = [
  { id: "event", kind: "event", title: "Your season", headline: "Two events.", stats: [{ id: "events", label: "Events", value: 2, unit: "count" }] },
  { id: "scouting", kind: "scouting", title: "Scouting", headline: "You scouted 40 matches.", stats: [{ id: "matches", label: "Matches", value: 40, unit: "count" }] },
  { id: "awards", kind: "awards", title: "Awards", headline: "One award.", stats: [], items: ["Inspire"] },
];

function setup() {
  const store = new FakeStore();
  store.seed(`${frc("users")}/${OWNER.uid}`, { displayName: "Ada Lovelace", teamId: "T1" });
  store.seed(`${frc("users")}/${BOB.uid}`, { displayName: "Bob", teamId: "T1" });
  store.seed(`${frc("users")}/${CAT.uid}`, { displayName: "Cat", teamId: "T2" });
  // Cat's pointer is another team, but she has an active membership on T1.
  store.seed(`${frc("memberships")}/T1_${CAT.uid}`, { uid: CAT.uid, teamId: "T1", status: "active", origin: "verified", name: "Cat", joinedAt: 1, leftAt: null, endedBy: null, updatedAt: 1 });
  store.seed(`${frc("users")}/${OUTSIDER.uid}`, { displayName: "Out", teamId: "T9" });
  let n = 0;
  const clock = { now: NOW };
  const env = (): ShareEnv => ({ store, nowMs: clock.now, newId: () => `id${++n}`, rateLimit: async () => true });
  const call = (caller: { uid: string; name: string } | null, body: Record<string, unknown>) => handleRecapShare(env(), caller, { program: "frc", teamId: "T1", ...body });
  return { store, clock, call };
}

const save = (over: Record<string, unknown> = {}) => ({ action: "save", gameId: "frc-2025", gameName: "Reefscape", parts: PARTS, excluded: [], sharedWithUids: [BOB.uid], linkEnabled: false, ...over });

describe("handleRecapShare", () => {
  it("refuses a signed-out caller, a bad program and someone off the team", async () => {
    const { call } = setup();
    expect((await call(null, save())).status).toBe(401);
    expect((await handleRecapShare({ store: new FakeStore(), nowMs: NOW, newId: () => "x", rateLimit: async () => true }, OWNER, { program: "nope", teamId: "T1" })).status).toBe(400);
    expect((await call(OUTSIDER, save())).body.code).toBe("not_on_team");
  });

  it("saves the chosen parts under the profile name, never the excluded ones, and shows them to a named teammate", async () => {
    const { store, call } = setup();
    const r = await call(OWNER, save({ excluded: ["scouting"] }));
    expect(r.status).toBe(200);
    const share = r.body.share as { id: string; linkToken: string | null };
    expect(share.linkToken).toBeNull();
    const stored = store.read(`${frc(SHARES)}/${share.id}`)!;
    expect(stored.ownerName).toBe("Ada Lovelace");
    expect((stored.parts as RecapPart[]).map((p) => p.id)).toEqual(["event", "awards"]);

    const view = await call(BOB, { action: "view", id: share.id });
    expect(view.status).toBe(200);
    expect((view.body.share as { parts: RecapPart[] }).parts.map((p) => p.id)).toEqual(["event", "awards"]);
    // Not named and no link: Cat (on the team) cannot open it.
    expect((await call(CAT, { action: "view", id: share.id })).status).toBe(404);
  });

  it("opens by link only for team members while the link is on; a new link stops the old one", async () => {
    const { store, call } = setup();
    const r = await call(OWNER, save({ sharedWithUids: [], linkEnabled: true }));
    const { id, linkToken } = r.body.share as { id: string; linkToken: string };
    expect(linkToken).toBeTruthy();
    expect((await call(CAT, { action: "view", id, token: linkToken })).status).toBe(200);
    // The share names its own team: a viewer whose current team is another one still opens it (Cat's pointer is T2).
    expect((await handleRecapShare({ store, nowMs: NOW, newId: () => "z", rateLimit: async () => true }, CAT, { program: "frc", action: "view", id, token: linkToken })).status).toBe(200);
    expect((await call(CAT, { action: "view", id, token: "wrong" })).status).toBe(404);
    // Someone off the team never opens it, link or not.
    expect((await call(OUTSIDER, { action: "view", id, token: linkToken })).status).toBe(403);

    const fresh = await call(OWNER, { action: "new-link", gameId: "frc-2025" });
    const next = (fresh.body.share as { linkToken: string }).linkToken;
    expect(next).not.toBe(linkToken);
    expect((await call(CAT, { action: "view", id, token: linkToken })).status).toBe(404);
    expect((await call(CAT, { action: "view", id, token: next })).status).toBe(200);

    await call(OWNER, save({ sharedWithUids: [], linkEnabled: true }));
    await call(OWNER, save({ sharedWithUids: [BOB.uid], linkEnabled: false }));
    expect((await call(CAT, { action: "view", id, token: next })).status).toBe(404);
  });

  it("only names teammates, and needs someone to share with and at least one part", async () => {
    const { call } = setup();
    expect((await call(OWNER, save({ sharedWithUids: [OUTSIDER.uid] }))).body.code).toBe("not_on_team");
    expect((await call(OWNER, save({ sharedWithUids: [] }))).body.code).toBe("nobody");
    expect((await call(OWNER, save({ excluded: ["event", "scouting", "awards"] }))).body.code).toBe("nothing_shared");
    expect((await call(OWNER, save({ parts: [{ id: "x", kind: "bad", stats: [] }] }))).body.code).toBe("bad_parts");
  });

  it("keeps one share per game and refreshes it only when it is over 30 minutes old", async () => {
    const { store, clock, call } = setup();
    const first = (await call(OWNER, save())).body.share as { id: string };
    const second = (await call(OWNER, save({ sharedWithUids: [BOB.uid, CAT.uid] }))).body.share as { id: string };
    expect(second.id).toBe(first.id);
    expect(store.ids(frc(SHARES))).toHaveLength(1);

    const newer = PARTS.map((p) => (p.id === "scouting" ? { ...p, headline: "You scouted 41 matches." } : p));
    expect((await call(OWNER, { action: "refresh", gameId: "frc-2025", parts: newer })).body.refreshed).toBe(false);
    clock.now += STALE_MS + 1;
    expect((await call(OWNER, { action: "refresh", gameId: "frc-2025", parts: newer })).body.refreshed).toBe(true);
    const parts = store.read(`${frc(SHARES)}/${first.id}`)!.parts as RecapPart[];
    expect(parts.find((p) => p.id === "scouting")!.headline).toBe("You scouted 41 matches.");
    // A game nobody shared is never written.
    expect((await call(OWNER, { action: "refresh", gameId: "frc-2026", parts: newer })).body.refreshed).toBe(false);
    expect(store.ids(frc(SHARES))).toHaveLength(1);
  });

  it("lists what is shared with the caller, and stop deletes the share", async () => {
    const { store, call } = setup();
    const { id } = (await call(OWNER, save())).body.share as { id: string };
    const list = await call(BOB, { action: "shared-with-me" });
    expect(list.body.shares).toEqual([{ id, ownerUid: OWNER.uid, ownerName: "Ada Lovelace", gameName: "Reefscape", updatedAt: NOW }]);
    expect((await call(OWNER, { action: "shared-with-me" })).body.shares).toEqual([]);
    expect((await call(OWNER, { action: "get", gameId: "frc-2025" })).body.share).toMatchObject({ id, sharedWithUids: [BOB.uid] });

    expect((await call(OWNER, { action: "stop", gameId: "frc-2025" })).body.stopped).toBe(true);
    expect(store.has(`${frc(SHARES)}/${id}`)).toBe(false);
    expect((await call(BOB, { action: "view", id })).status).toBe(404);
  });

  it("ends a share when the owner leaves the team, and a viewer who left cannot open it", async () => {
    const { store, call } = setup();
    const { id } = (await call(OWNER, save())).body.share as { id: string };
    store.seed(`${frc("users")}/${BOB.uid}`, { displayName: "Bob", teamId: "T5" });
    expect((await call(BOB, { action: "view", id })).status).toBe(403);
    store.seed(`${frc("users")}/${BOB.uid}`, { displayName: "Bob", teamId: "T1" });
    store.seed(`${frc("users")}/${OWNER.uid}`, { displayName: "Ada Lovelace", teamId: "T5" });
    expect((await call(BOB, { action: "view", id })).status).toBe(404);
  });

  it("never lets a viewer change the owner's share", async () => {
    const { store, call } = setup();
    const { id } = (await call(OWNER, save())).body.share as { id: string };
    // Bob's own save creates Bob's own share; the owner's document is untouched.
    await call(BOB, save({ sharedWithUids: [OWNER.uid] }));
    expect(store.read(`${frc(SHARES)}/${id}`)!.ownerUid).toBe(OWNER.uid);
    expect(store.read(`${frc(SHARES)}/${id}`)!.sharedWithUids).toEqual([BOB.uid]);
    expect((await call(BOB, { action: "stop", gameId: "frc-2025" })).body.stopped).toBe(true);
    expect(store.has(`${frc(SHARES)}/${id}`)).toBe(true);
  });
});

describe("cleanParts", () => {
  it("keeps the model's shape and refuses anything else", () => {
    expect(cleanParts(PARTS)).toEqual(PARTS);
    expect(cleanParts([{ ...PARTS[0], stats: [{ id: "a", label: "A", value: Number.NaN, unit: "count" }] }])).toBeNull();
    expect(cleanParts("nope")).toBeNull();
    expect(cleanParts(Array.from({ length: 41 }, () => PARTS[0]))).toBeNull();
  });
});
