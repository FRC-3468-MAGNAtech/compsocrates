// The snapshot route, with a fake Admin SDK (documents by path, counted reads) and a fake `next/cache` (a persisted cache shared by every "instance"): authorization, team
// isolation with the memberships switch ON and OFF, the pointer read on every request, TTL and manual freshness, the Refresh throttle, chunking at 5,000 rows, the
// quota, the flags, the cache-entry cap and the meter counters. Nothing here touches Firebase or the network.
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const docs = new Map<string, Record<string, unknown>>();
  const state = { token: null as string | null, reads: {} as Record<string, number>, failBuild: null as Error | null, buildQueries: 0, checkQueries: 0, failCheck: null as Error | null };
  const count = (path: string, n = 1) => {
    const parent = path.split("/").slice(0, -1).join("/");
    state.reads[parent] = (state.reads[parent] ?? 0) + n;
  };
  const snapOf = (path: string) => ({ id: path.split("/").pop() as string, exists: docs.has(path), data: () => docs.get(path), ref: { id: path.split("/").pop(), path, parent: { path: path.split("/").slice(0, -1).join("/") } } });
  const docRef = (path: string): Record<string, unknown> => ({
    firestore: {},
    path,
    get: async () => {
      if (docs.has(path)) count(path);
      return snapOf(path);
    },
  });
  type Opts = { order?: [string, string]; limit?: number };
  const query = (collectionPath: string, filters: [string, string, unknown][], opts: Opts = {}): Record<string, unknown> => {
    const matching = () => [...docs.keys()].filter((p) => p.startsWith(collectionPath + "/") && p.split("/").length === collectionPath.split("/").length + 1).filter((p) => filters.every(([f, op, v]) => (op === "in" ? (v as unknown[]).includes(docs.get(p)?.[f]) : docs.get(p)?.[f] === v)));
    const failIfAsked = () => {
      if (state.failBuild && !collectionPath.endsWith("users")) throw state.failBuild;
    };
    return {
      firestore: {},
      where: (field: string, op: string, value: unknown) => query(collectionPath, [...filters, [field, op, value]], opts),
      // T-278 change-check: orderBy + limit (the newest stamp) and count(); the fake orders strings and numbers only, enough for ISO stamps
      orderBy: (field: string, dir: string = "asc") => query(collectionPath, filters, { ...opts, order: [field, dir] }),
      limit: (n: number) => query(collectionPath, filters, { ...opts, limit: n }),
      count: () => ({
        get: async () => {
          failIfAsked();
          if (state.failCheck) throw state.failCheck;
          state.checkQueries += 1;
          const n = matching().length;
          return { data: () => ({ count: n }) };
        },
      }),
      get: async () => {
        failIfAsked();
        let rows = matching();
        if (opts.order || opts.limit !== undefined) {
          if (state.failCheck) throw state.failCheck;
          state.checkQueries += 1;
        } else state.buildQueries += 1;
        if (opts.order) {
          const [field, dir] = opts.order;
          rows = rows.filter((p) => docs.get(p)?.[field] !== undefined).sort((a, b) => {
            const x = docs.get(a)?.[field] as string | number;
            const y = docs.get(b)?.[field] as string | number;
            return (x < y ? -1 : x > y ? 1 : 0) * (dir === "desc" ? -1 : 1);
          });
        }
        if (opts.limit !== undefined) rows = rows.slice(0, opts.limit);
        for (const p of rows) count(p);
        return { docs: rows.map(snapOf), size: rows.length };
      },
    };
  };
  const db = { firestore: {}, doc: (path: string) => docRef(path), collection: (path: string) => ({ ...query(path, []), doc: (id: string) => docRef(path + "/" + id) }) };
  return { docs, state, db };
});

vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: () => h.db }));
vi.mock("@/lib/server/require-user", () => ({
  serverSignInProblem: () => null,
  verifyBearerToken: async (request: Request) => {
    const match = request.headers.get("authorization")?.match(/^Bearer (.+)$/);
    return match && match[1] !== "bad" ? { uid: match[1] } : null;
  },
}));
vi.mock("next/cache", async () => await import("@/test-stubs/fake-next-cache"));

import { cacheCalls, cacheEntries, dropCacheEntries, resetFakeNextCache, settleRevalidations } from "@/test-stubs/fake-next-cache";
import { handleSnapshot, resetSnapshotRateForTests } from "@/lib/server/snapshot-route";
import { resetSnapshotCacheForTests } from "@/lib/server/snapshot-cache";
import { invalidateAppSettingsCache, resetMembershipsEnabledCache } from "@/lib/server/team-settings";
import { flushServerMeter, pendingServerCountsForTests, pendingSnapshotCountsForTests, resetServerMeterForTests } from "@/lib/server/read-meter";
import { csUserToMember } from "@/data/cs/users";
import { ftcUserToMember } from "@/data/ftc/users";
import { csSessionToPractice } from "@/data/cs/practice";
import { ftcDocsToPracticeSessions } from "@/lib/ftc/practice";
import { CHUNK_TARGET_BYTES } from "@/lib/snapshot/model";

const ON = { snapshotRoutesEnabled: true, snapshotRoster: true, snapshotLibrary: true };
const settings = (extra: Record<string, unknown> = {}) => {
  h.docs.set("appSettings/global", { ...ON, ...extra });
  invalidateAppSettingsCache();
  resetMembershipsEnabledCache();
};
const ts = (ms: number) => ({ toMillis: () => ms });

let T0 = 1_800_000_000_000;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a response body is read freely by the assertions
type Out = { status: number; body: Record<string, any>; headers: Headers };
async function call(dataset: string, uid: string | null, query: string = "program=frc", at: number = T0): Promise<Out> {
  const res = await handleSnapshot(new Request(`http://x/api/snapshot/${dataset}?${query}`, { headers: uid ? { authorization: `Bearer ${uid}` } : {} }), dataset, at);
  settleRevalidations(); // Next applies a tag expiry made during a request again when the request ends (T-085)
  return { status: res.status, body: await res.json(), headers: res.headers };
}
const usersRead = (path = "users") => h.state.reads[path] ?? 0;

function seedTeams() {
  h.docs.set("users/a1", { teamId: "TA", displayName: "Ana A", email: "ana@example.org", role: "match-scout", createdAt: ts(1_700_000_000_000) });
  h.docs.set("users/a2", { teamId: "TA", displayName: "Al A", email: "al@example.org", role: "lead-scout", isTeamAdmin: true });
  h.docs.set("users/b1", { teamId: "TB", displayName: "Bo B", email: "bo@example.org", role: "match-scout" });
  h.docs.set("users/nobody", { displayName: "No Team", email: "nt@example.org" });
}

beforeEach(() => {
  h.docs.clear();
  h.state.reads = {};
  h.state.failBuild = null;
  h.state.buildQueries = 0;
  h.state.checkQueries = 0;
  h.state.failCheck = null;
  resetFakeNextCache();
  resetSnapshotCacheForTests();
  resetSnapshotRateForTests();
  resetServerMeterForTests();
  T0 += 36_000_000; // a new window per test so nothing leaks through time; a multiple of every TTL used here (30 s to 1 h), so a time slot starts exactly at T0
  settings();
  seedTeams();
});

describe("authorization", () => {
  it("no token: 401, and nothing is read", async () => {
    const r = await call("roster", null);
    expect(r.status).toBe(401);
    expect(r.body.code).toBe("not_signed_in");
    expect(Object.keys(h.state.reads)).toEqual([]);
  });
  it("a bad token: 401", async () => {
    expect((await call("roster", "bad")).status).toBe(401);
  });
  it("an unknown dataset is 404; entries with the master switch off is 404 `snapshot_disabled`", async () => {
    expect((await call("nope", "a1")).status).toBe(404);
    h.docs.set("appSettings/global", { snapshotEntries: true });
    invalidateAppSettingsCache();
    const r = await call("entries", "a1");
    expect(r.status).toBe(404);
    expect(r.body.code).toBe("snapshot_disabled");
  });
  it("the program is required and must be a program", async () => {
    expect((await call("roster", "a1", "chunk=0")).body.code).toBe("program_required");
    expect((await call("roster", "a1", "program=zzz")).body.code).toBe("unknown_program");
    expect((await call("roster", "a1", "program=frc&chunk=-1")).body.code).toBe("bad_chunk");
    expect((await call("roster", "a1", "program=frc&chunk=abc")).body.code).toBe("bad_chunk");
    expect((await call("roster", "a1", "program=frc&chunk=5")).body.code).toBe("bad_chunk");
  });
  it("a person with no team gets 403 `no_team` for the roster", async () => {
    const r = await call("roster", "nobody");
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("no_team");
  });
  it("a person with no user document at all gets 403 too", async () => {
    expect((await call("roster", "ghost")).status).toBe(403);
  });
  it("the client cannot ask for another team: a teamId in the query is ignored, the caller's own team is served", async () => {
    const r = await call("roster", "a1", "program=frc&teamId=TB&team=TB");
    expect(r.status).toBe(200);
    expect(r.body.teamId).toBe("TA");
    expect(r.body.rows.map((m: { uid: string }) => m.uid).sort()).toEqual(["a1", "a2"]);
  });
  it("a caller hammering the route is limited (per instance)", async () => {
    let last = 200;
    for (let i = 0; i < 100; i += 1) last = (await call("roster", "a1")).status;
    expect(last).toBe(429);
  });
});

describe("the flags: the master switch AND the dataset's own", () => {
  it.each([
    [{ snapshotRoutesEnabled: false, snapshotRoster: true }, "roster", 404],
    [{ snapshotRoutesEnabled: true, snapshotRoster: false }, "roster", 404],
    [{ snapshotRoutesEnabled: true }, "roster", 404],
    [{ snapshotRoutesEnabled: true, snapshotRoster: true, snapshotLibrary: false }, "library", 404],
    [{ snapshotRoutesEnabled: true, snapshotRoster: true, snapshotLibrary: true }, "library", 200],
    [{ snapshotRoutesEnabled: true, snapshotRoster: true }, "roster", 200],
  ])("%j for %s answers %i", async (flags, dataset, status) => {
    h.docs.set("appSettings/global", flags);
    invalidateAppSettingsCache();
    const r = await call(dataset, "a1");
    expect(r.status).toBe(status);
    if (status === 404) expect(r.body.code).toBe("snapshot_disabled");
  });
  it("no settings document at all is OFF", async () => {
    h.docs.delete("appSettings/global");
    invalidateAppSettingsCache();
    expect((await call("roster", "a1")).status).toBe(404);
  });
});

describe("the active team is read fresh on EVERY request and never cached", () => {
  it("each request reads the caller's user document once, hit or miss", async () => {
    await call("roster", "a1");
    await call("roster", "a1");
    await call("roster", "a1");
    expect(usersRead()).toBeGreaterThanOrEqual(3);
    // the user document itself: three requests, three reads of users/a1 (the roster rebuild reads users by query only once)
    const before = usersRead();
    await call("roster", "a1");
    expect(usersRead()).toBe(before + 1);
  });

  it("right after a team switch the next request serves the NEW team's roster and none of the old team's", async () => {
    const first = await call("roster", "a1");
    expect(first.body.teamId).toBe("TA");
    h.docs.set("users/a1", { ...h.docs.get("users/a1"), teamId: "TB" });
    const second = await call("roster", "a1");
    expect(second.body.teamId).toBe("TB");
    expect(second.body.rows.map((m: { uid: string }) => m.uid).sort()).toEqual(["a1", "b1"]);
    // Check the row uids, not the whole body: the body carries a random hex `buildId` that can contain "a2" (T-083).
    expect(second.body.rows.map((m: { uid: string }) => m.uid)).not.toContain("a2");
    expect(JSON.stringify(second.body)).not.toContain("al@example.org");
  });
});

describe("no cross-team leakage", () => {
  it("team A is never served team B's members, and the cache entries are separate per team", async () => {
    const a = await call("roster", "a1");
    const b = await call("roster", "b1");
    expect(a.body.rows.map((m: { uid: string }) => m.uid).sort()).toEqual(["a1", "a2"]);
    expect(b.body.rows.map((m: { uid: string }) => m.uid)).toEqual(["b1"]);
    expect(JSON.stringify(a.body)).not.toContain("bo@example.org");
    expect(JSON.stringify(b.body)).not.toContain("ana@example.org");
    // team B's request after team A's is a MISS of its own, not a hit on A's copy
    expect(b.headers.get("x-snapshot-cache")).toBe("MISS");
    const again = await call("roster", "a2");
    expect(again.headers.get("x-snapshot-cache")).toBe("HIT");
    expect(again.body.teamId).toBe("TA");
  });

  describe("memberships switch OFF and ON", () => {
    const seedMemberships = () => {
      h.docs.set("memberships/a3_TA", { uid: "a3", teamId: "TA", name: "Past-Active A3", status: "active", origin: "verified", role: "pit-scout", joinedAt: 5 });
      h.docs.set("memberships/a4_TA", { uid: "a4", teamId: "TA", name: "Left A4", status: "past", origin: "verified", joinedAt: 5 });
      h.docs.set("memberships/b9_TB", { uid: "b9", teamId: "TB", name: "Other Team B9", status: "active", origin: "verified", joinedAt: 5 });
      h.docs.set("users/a3", { teamId: "TC", displayName: "A3 on another active team" });
    };
    it("OFF: exactly the users query, no membership rows even if they exist", async () => {
      seedMemberships();
      const r = await call("roster", "a1");
      expect(r.body.rows.map((m: { uid: string }) => m.uid).sort()).toEqual(["a1", "a2"]);
      expect(h.state.reads["memberships"] ?? 0).toBe(0);
    });
    it("ON: the team's ACTIVE memberships are merged in (never a past one, never another team's)", async () => {
      settings({ membershipsEnabled: true });
      seedMemberships();
      const r = await call("roster", "a1");
      const uids = r.body.rows.map((m: { uid: string }) => m.uid);
      expect(uids).toEqual(["a1", "a2", "a3"]); // users first, then memberships a person's user document does not already give
      expect(uids).not.toContain("a4");
      expect(uids).not.toContain("b9");
      const a3 = r.body.rows.find((m: { uid: string }) => m.uid === "a3");
      expect(a3).toMatchObject({ name: "Past-Active A3", email: "" });
      // and team B's view stays clean
      const b = await call("roster", "b1");
      expect(b.body.rows.map((m: { uid: string }) => m.uid).sort()).toEqual(["b1", "b9"]);
    });
  });

  it("the library of a program with team-owned matches never carries another team's hand-made matches", async () => {
    h.docs.set("programs/ftc/users/f1", { teamId: "FA", displayName: "Fi" });
    h.docs.set("programs/ftc/libraryMatches/api1", { published: true, origin: "api", eventCode: "E1", seasonId: "s" });
    h.docs.set("programs/ftc/libraryMatches/mineA", { published: true, origin: "manual", teamId: "FA", eventCode: "E2", seasonId: "s" });
    h.docs.set("programs/ftc/libraryMatches/mineB", { published: true, origin: "manual", teamId: "FB", eventCode: "E3", seasonId: "s" });
    h.docs.set("programs/ftc/libraryMatches/draftA", { published: false, origin: "manual", teamId: "FA", eventCode: "E2", seasonId: "s" });
    h.docs.set("programs/ftc/libraryMatches/draftApi", { published: false, origin: "api", eventCode: "E1", seasonId: "s" });
    // two parts (the shared official matches, then this team's own): chunk 0 is the first part, chunk 1 the second
    const r = await call("library", "f1", "program=ftc&chunk=0");
    const own = await call("library", "f1", "program=ftc&chunk=1");
    expect(r.status).toBe(200);
    expect(r.body.teamId).toBe("FA");
    expect(r.body.chunks).toBe(2);
    expect([...r.body.rows, ...own.body.rows].map((d: { id: string }) => d.id).sort()).toEqual(["api1", "mineA"]);
  });
});

describe("the library is one shared copy per program", () => {
  beforeEach(() => {
    for (let i = 0; i < 6; i += 1) h.docs.set(`libraryMatches/m${i}`, { published: i !== 5, eventCode: "2026arli", seasonId: "rebuilt", matchType: "qualification", matchNumber: i, createdAt: ts(1_700_000_000_000 + i) });
  });
  it("two teams share one build: the second team's request is a HIT, and it reads no library documents; only published matches are in it", async () => {
    const a = await call("library", "a1");
    expect(a.headers.get("x-snapshot-cache")).toBe("MISS");
    expect(a.body.rows.map((d: { id: string }) => d.id)).toEqual(["m0", "m1", "m2", "m3", "m4"]);
    expect(a.body.teamId).toBeNull();
    const readsAfterBuild = h.state.reads["libraryMatches"];
    const b = await call("library", "b1");
    expect(b.headers.get("x-snapshot-cache")).toBe("HIT");
    expect(h.state.reads["libraryMatches"]).toBe(readsAfterBuild);
    expect(b.body.rows).toEqual(a.body.rows);
  });
  it("a person with no team can still be served the shared library", async () => {
    const r = await call("library", "nobody");
    expect(r.status).toBe(200);
    expect(r.body.rows).toHaveLength(5);
  });
});

describe("TTL and manual freshness", () => {
  it("MISS, then HITs that read no roster documents, then a MISS once the TTL has passed, then HITs again (T-085: no second build after a new period)", async () => {
    const first = await call("roster", "a1", "program=frc", T0);
    expect(first.headers.get("x-snapshot-cache")).toBe("MISS");
    const built = Number(first.headers.get("x-snapshot-built-at"));
    expect(built).toBe(T0);
    const usersAfterFirst = usersRead();
    const second = await call("roster", "a1", "program=frc", T0 + 100_000);
    expect(second.headers.get("x-snapshot-cache")).toBe("HIT");
    expect(second.headers.get("x-snapshot-built-at")).toBe(String(built));
    // the only new read is the caller's own user document (the pointer): the roster query did not run
    expect(usersRead()).toBe(usersAfterFirst + 1);
    const third = await call("roster", "a1", "program=frc", T0 + 120_001);
    expect(third.headers.get("x-snapshot-cache")).toBe("MISS");
    expect(Number(third.headers.get("x-snapshot-built-at"))).toBe(T0 + 120_001);
    // the request after a new period's rebuild is a HIT: nothing was expired, so nothing needs building twice
    const buildsBefore = h.state.buildQueries;
    for (const at of [T0 + 121_000, T0 + 150_000, T0 + 200_000]) {
      const again = await call("roster", "a1", "program=frc", at);
      expect(again.headers.get("x-snapshot-cache")).toBe("HIT");
      expect(again.headers.get("x-snapshot-built-at")).toBe(String(T0 + 120_001));
    }
    expect(h.state.buildQueries).toBe(buildsBefore);
  });

  it("the owner changes the TTL in appSettings/global (no deploy): 600 s keeps a 5-minute-old copy fresh, 30 s does not", async () => {
    settings({ snapshotTtl: { roster: 600 } });
    await call("roster", "a1", "program=frc", T0);
    const kept = await call("roster", "a1", "program=frc", T0 + 300_000);
    expect(kept.headers.get("x-snapshot-cache")).toBe("HIT");
    settings({ snapshotTtl: { roster: 30 } });
    // a changed TTL is a new cache key: the next request builds (a MISS) and the one after holds
    const dropped = await call("roster", "a1", "program=frc", T0 + 300_001);
    expect(dropped.headers.get("x-snapshot-cache")).toBe("MISS");
    expect((await call("roster", "a1", "program=frc", T0 + 310_000)).headers.get("x-snapshot-cache")).toBe("HIT");
  });

  it("a TTL below 30 s is lifted to 30 s", async () => {
    settings({ snapshotTtl: { roster: 1 } });
    await call("roster", "a1", "program=frc", T0);
    expect((await call("roster", "a1", "program=frc", T0 + 29_000)).headers.get("x-snapshot-cache")).toBe("HIT");
    expect((await call("roster", "a1", "program=frc", T0 + 30_000)).headers.get("x-snapshot-cache")).toBe("MISS");
  });

  it("a TTL above 3,600 s is lowered to 3,600 s", async () => {
    settings({ snapshotTtl: { roster: 999_999 } });
    await call("roster", "a1", "program=frc", T0);
    expect((await call("roster", "a1", "program=frc", T0 + 3_599_000)).headers.get("x-snapshot-cache")).toBe("HIT");
    expect((await call("roster", "a1", "program=frc", T0 + 3_600_000)).headers.get("x-snapshot-cache")).toBe("MISS");
  });

  it("a rebuild shows a roster change made after the first build (and a HIT before it does not)", async () => {
    await call("roster", "a1", "program=frc", T0);
    h.docs.set("users/a9", { teamId: "TA", displayName: "New Nia", role: "match-scout" });
    const hit = await call("roster", "a1", "program=frc", T0 + 60_000);
    expect(hit.body.rows.map((m: { uid: string }) => m.uid)).not.toContain("a9");
    const rebuilt = await call("roster", "a1", "program=frc", T0 + 130_000);
    expect(rebuilt.body.rows.map((m: { uid: string }) => m.uid)).toContain("a9");
  });
});

describe("Refresh: at most one rebuild per 2 minutes per team and dataset", () => {
  it("inside the throttle: THROTTLED, the current data, and the remaining wait", async () => {
    await call("roster", "a1", "program=frc", T0);
    h.docs.set("users/a9", { teamId: "TA", displayName: "New Nia", role: "match-scout" });
    const r = await call("roster", "a1", "program=frc&refresh=1", T0 + 30_000);
    expect(r.status).toBe(200);
    expect(r.headers.get("x-snapshot-cache")).toBe("THROTTLED");
    expect(r.body.refreshWaitMs).toBe(90_000);
    expect(r.body.rows.map((m: { uid: string }) => m.uid)).not.toContain("a9");
  });
  it("after 2 minutes it rebuilds on demand even when the TTL says fresh", async () => {
    settings({ snapshotTtl: { roster: 3600 } });
    await call("roster", "a1", "program=frc", T0);
    h.docs.set("users/a9", { teamId: "TA", displayName: "New Nia", role: "match-scout" });
    const r = await call("roster", "a1", "program=frc&refresh=1", T0 + 120_000);
    expect(r.headers.get("x-snapshot-cache")).toBe("REBUILD");
    expect(r.body.refreshWaitMs).toBeNull();
    expect(r.body.rows.map((m: { uid: string }) => m.uid)).toContain("a9");
    // KNOWN COST (T-085): a Refresh expires the tag, and Next applies that expiry again when the request ends, so the entry the Refresh just stored is expired too:
    // the next request builds once more (a MISS) and from then on the copy holds and the throttle applies. Only a user-pressed, throttled Refresh pays it.
    const next = await call("roster", "a1", "program=frc&refresh=1", T0 + 121_000);
    expect(next.headers.get("x-snapshot-cache")).toBe("MISS");
    const again = await call("roster", "a1", "program=frc&refresh=1", T0 + 122_000);
    expect(again.headers.get("x-snapshot-cache")).toBe("THROTTLED");
    expect(again.body.refreshWaitMs).toBe(119_000);
  });
  it("a TTL period that has passed is a plain MISS (a 30 s TTL is over at 40 s), also when a Refresh arrives with it; no expiry is made", async () => {
    settings({ snapshotTtl: { roster: 30 } });
    await call("roster", "a1", "program=frc", T0);
    const r = await call("roster", "a1", "program=frc&refresh=1", T0 + 40_000);
    expect(r.headers.get("x-snapshot-cache")).toBe("MISS");
    expect((await call("roster", "a1", "program=frc", T0 + 41_000)).headers.get("x-snapshot-cache")).toBe("HIT");
  });
  it("many teams pressing Refresh together cause one rebuild each, and one team's Refresh does not rebuild another's", async () => {
    await call("roster", "a1", "program=frc", T0);
    await call("roster", "b1", "program=frc", T0);
    const before = h.state.buildQueries;
    const results = await Promise.all([call("roster", "a1", "program=frc&refresh=1", T0 + 5_000), call("roster", "a2", "program=frc&refresh=1", T0 + 5_000)]);
    expect(results.every((r) => r.headers.get("x-snapshot-cache") === "THROTTLED")).toBe(true);
    expect(h.state.buildQueries).toBe(before);
  });
});

describe("the cache is shared across server instances", () => {
  it("a second instance (no memory of the first) serves the same copy as a HIT, reading the chunk from the shared cache", async () => {
    const first = await call("roster", "a1", "program=frc", T0);
    expect(first.headers.get("x-snapshot-cache")).toBe("MISS");
    resetSnapshotCacheForTests(); // another instance: its memory is empty, the persisted cache is not
    const queriesBefore = h.state.buildQueries;
    const second = await call("roster", "a2", "program=frc", T0 + 1_000);
    expect(second.headers.get("x-snapshot-cache")).toBe("HIT");
    expect(second.body.rows).toEqual(first.body.rows);
    expect(h.state.buildQueries).toBe(queriesBefore);
  });
  it("a chunk that left the shared cache (and is not held by this instance) is rebuilt once, not an error", async () => {
    await call("roster", "a1", "program=frc", T0);
    resetSnapshotCacheForTests();
    resetFakeNextCache(); // everything gone, including the manifest
    const r = await call("roster", "a1", "program=frc", T0 + 1_000);
    expect(r.status).toBe(200);
    expect(r.body.rows).toHaveLength(2);
  });
});

describe("failures", () => {
  it("the daily quota while building answers 503 `quota_exceeded` and caches nothing", async () => {
    h.state.failBuild = Object.assign(new Error("8 RESOURCE_EXHAUSTED: Quota exceeded."), { code: 8 });
    const r = await call("library", "a1");
    expect(r.status).toBe(503);
    expect(r.body.code).toBe("quota_exceeded");
    expect(cacheEntries()).toHaveLength(0);
  });
  it("a rebuild that fails serves the last copy this instance has, marked stale", async () => {
    h.docs.set("libraryMatches/m1", { published: true, eventCode: "e", seasonId: "s", matchType: "qualification", matchNumber: 1 });
    const ok = await call("library", "a1", "program=frc", T0);
    expect(ok.status).toBe(200);
    h.state.failBuild = new Error("boom");
    const stale = await call("library", "a1", "program=frc", T0 + 2_000_000);
    expect(stale.status).toBe(200);
    expect(stale.body.stale).toBe(true);
    expect(stale.headers.get("x-snapshot-stale")).toBe("1");
    expect(stale.body.rows).toEqual(ok.body.rows);
    // and it does not hammer Firestore: the next request inside the backoff does not try again
    const queries = h.state.buildQueries;
    await call("library", "a1", "program=frc", T0 + 2_005_000);
    expect(h.state.buildQueries).toBe(queries);
  });
  it("no stale copy to serve: the failure is reported (500), never an empty success", async () => {
    h.state.failBuild = new Error("boom");
    const r = await call("library", "a1");
    expect(r.status).toBe(500);
  });
});

describe("chunking through the route at 5,000 rows", () => {
  it("5,000 library documents of 4 KB come back as chunks under the target, every cache entry under 2 MB, the rows in order and complete", async () => {
    const pad = "p".repeat(4000);
    for (let i = 0; i < 5_000; i += 1) h.docs.set(`libraryMatches/m${String(i).padStart(5, "0")}`, { published: true, seasonId: "s", eventCode: "e", matchType: "qualification", matchNumber: i, notes: pad });
    const first = await call("library", "a1", "program=frc&chunk=0", T0);
    expect(first.status).toBe(200);
    const chunks = first.body.chunks as number;
    expect(chunks).toBeGreaterThanOrEqual(17);
    expect(first.headers.get("x-snapshot-chunks")).toBe(String(chunks));
    expect(first.headers.get("x-snapshot-oversize")).toBeNull();
    const all: string[] = first.body.rows.map((d: { id: string }) => d.id);
    for (let c = 1; c < chunks; c += 1) {
      const r = await call("library", "a1", `program=frc&chunk=${c}`, T0 + c);
      expect(r.headers.get("x-snapshot-cache")).toBe("HIT");
      expect(r.body.buildId).toBe(first.body.buildId);
      all.push(...r.body.rows.map((d: { id: string }) => d.id));
    }
    expect(all).toHaveLength(5_000);
    expect(all).toEqual([...all].sort());
    expect(new Set(all).size).toBe(5_000);
    for (const e of cacheEntries()) expect(e.bytes).toBeLessThan(2 * 1024 * 1024);
    const biggest = Math.max(...cacheEntries().filter((e) => e.key.includes("chunk")).map((e) => e.bytes));
    expect(biggest).toBeLessThanOrEqual(CHUNK_TARGET_BYTES + 4096);
    expect((await call("library", "a1", `program=frc&chunk=${chunks}`, T0 + 99)).body.code).toBe("bad_chunk");
  }, 60_000);

  it("a chunk that WOULD exceed the cache cap is not left to fail silently: it is reported in the header and the meter, served, and held in this instance's memory", async () => {
    settings({ readMeterEnabled: true });
    await call("library", "a1", "program=frc", T0); // learns the meter is ON (the shared settings snapshot)
    resetServerMeterForTests();
    resetSnapshotCacheForTests();
    resetFakeNextCache();
    h.docs.set("libraryMatches/huge", { published: true, seasonId: "s", eventCode: "e", matchType: "qualification", matchNumber: 1, blob: "z".repeat(2_200_000) });
    const r = await call("library", "a1", "program=frc", T0 + 2_000_000);
    expect(r.status).toBe(200);
    expect(r.headers.get("x-snapshot-oversize")).toBe("1");
    expect(r.body.rows.find((d: { id: string }) => d.id === "huge")).toBeTruthy();
    expect(pendingSnapshotCountsForTests().library?.oversize).toBe(1);
    expect(cacheEntries().filter((e) => e.key.includes("chunk"))).toHaveLength(0); // nothing over the cap was offered to the cache
    // a second request on the same instance is served from memory without reading Firestore again
    const queries = h.state.buildQueries;
    const again = await call("library", "a1", "program=frc", T0 + 2_001_000);
    expect(again.status).toBe(200);
    expect(h.state.buildQueries).toBe(queries);
  }, 60_000);
});

describe("round trip: timestamps and fields survive the JSON, identical to the direct mapping", () => {
  it("roster members equal what the browser's own mapper produces from the same documents (root program)", async () => {
    const r = await call("roster", "a1");
    const direct = ["a1", "a2"].map((uid) => csUserToMember(uid, h.docs.get(`users/${uid}`) as never));
    expect(r.body.rows).toEqual(JSON.parse(JSON.stringify(direct)));
    expect(r.body.rows[0].joinedAtMs).toBe(1_700_000_000_000);
    expect(r.body.rows[0].email).toBe("ana@example.org");
  });
  it("roster members of the other program use that program's own mapper", async () => {
    h.docs.set("programs/ftc/users/f1", { teamId: "FA", displayName: "Fi F", email: "fi@example.org", primaryRole: "lead-scout", createdAt: ts(1_650_000_000_000) });
    h.docs.set("programs/ftc/users/f2", { teamId: "FA", displayName: "Fo F", email: "fo@example.org", primaryRole: "match-scout" });
    h.docs.set("programs/ftc/users/g1", { teamId: "FB", displayName: "Gus G" });
    const r = await call("roster", "f1", "program=ftc");
    const direct = ["f1", "f2"].map((uid) => ftcUserToMember(uid, h.docs.get(`programs/ftc/users/${uid}`) as never));
    expect(r.body.rows).toEqual(JSON.parse(JSON.stringify(direct)));
    expect(r.body.teamId).toBe("FA");
  });
  it("library documents keep every field; a Timestamp becomes the same milliseconds `toEpochMs` already reads", async () => {
    h.docs.set("libraryMatches/m1", { published: true, eventCode: "e", seasonId: "s", matchType: "qualification", matchNumber: 7, red: [254, 971, 118], video: { youtubeUrl: "u", startSec: 3 }, scoreKnown: false, note: null, createdAt: ts(1_711_111_111_111) });
    const r = await call("library", "a1");
    expect(r.body.rows).toEqual([{ id: "m1", data: { published: true, eventCode: "e", seasonId: "s", matchType: "qualification", matchNumber: 7, red: [254, 971, 118], video: { youtubeUrl: "u", startSec: 3 }, scoreKnown: false, note: null, createdAt: 1_711_111_111_111 } }]);
  });
});

describe("the meter: rebuilds count their documents, a hit reads none, and the route counters are kept", () => {
  it("requests, hits, misses, rebuilds, bytes and rows are counted under the dataset; documents under api/snapshot/<dataset>", async () => {
    settings({ readMeterEnabled: true });
    await call("roster", "a1", "program=frc", T0); // warms the instance (its counts are cleared below; the first-call case is the T-270 test)
    resetServerMeterForTests();
    resetSnapshotCacheForTests();
    resetFakeNextCache();
    await call("roster", "a1", "program=frc", T0 + 1_000); // MISS
    await call("roster", "a1", "program=frc", T0 + 2_000); // HIT
    await call("roster", "a2", "program=frc", T0 + 3_000); // HIT
    h.docs.set("users/a2", { ...h.docs.get("users/a2"), displayName: "Al Renamed", rosterChangedAt: T0 + 100_000 }); // a stamped edit: the next slot must rebuild
    await call("roster", "a1", "program=frc", T0 + 130_000); // MISS (a new TTL period, the roster changed)
    const usersBefore = pendingServerCountsForTests()["api~snapshot~roster"]?.users ?? 0;
    const countsBefore = pendingServerCountsForTests()["api~snapshot~roster"]?.["(count queries)"] ?? 0;
    await call("roster", "a1", "program=frc", T0 + 250_000); // a new TTL period with nothing changed: the build is reused (T-280)
    // the reused slot read the caller's pointer and the newest stamped user (2 users documents) and one count: no member list
    expect((pendingServerCountsForTests()["api~snapshot~roster"]?.users ?? 0) - usersBefore).toBe(2);
    expect((pendingServerCountsForTests()["api~snapshot~roster"]?.["(count queries)"] ?? 0) - countsBefore).toBe(1);
    const c = pendingSnapshotCountsForTests().roster;
    // a new TTL period is a plain MISS now (T-085); a REBUILD is only a Refresh or a forced rebuild
    expect(c).toMatchObject({ requests: 5, hits: 2, misses: 2, unchanged: 1, rows: 10 });
    expect(c.rebuilds ?? 0).toBe(0);
    expect(c.bytes).toBeGreaterThan(400);
    const docs = pendingServerCountsForTests()["api~snapshot~roster"] ?? {};
    // one change-check per new slot (T-280): 3 counts; the first found no stamped user (an empty result, billed as 1 read)
    expect(docs["(count queries)"]).toBe(3);
    expect(docs["(empty result)"]).toBe(1);
    const throttled = await call("roster", "a1", "program=frc&refresh=1", T0 + 131_000);
    expect(throttled.headers.get("x-snapshot-cache")).toBe("THROTTLED");
    expect(pendingSnapshotCountsForTests().roster.throttled).toBe(1);
  });
  it("T-270: the FIRST request after the meter is seen on (a fresh instance) counts its server reads, not only the ones after it", async () => {
    await call("roster", "nobody", "program=frc", T0); // the instance has seen the meter OFF (403, no team)
    settings({ readMeterEnabled: true }); // the owner turns it on; this instance has not loaded that yet
    resetServerMeterForTests();
    await flushServerMeter(h.db as never); // nothing pending: no write, but the once-a-minute flush clock starts now, so the counts stay pending to be checked
    const first = await call("roster", "a1", "program=frc", T0 + 1_000); // MISS: pointer + 2 members + the change-check (T-280): a count and an empty newest-stamp result
    expect(first.status).toBe(200);
    const docs = pendingServerCountsForTests()["api~snapshot~roster"] ?? {};
    expect(docs["appSettings"] ?? 0).toBe(0); // the one read the meter cannot see: the load that tells it the meter is on
    expect(Object.values(docs).reduce((a, b) => a + b, 0)).toBe(5);
    expect(pendingSnapshotCountsForTests().roster).toMatchObject({ requests: 1, misses: 1, rows: 2 });
  });
  it("while the meter is OFF nothing is counted", async () => {
    await call("roster", "a1");
    expect(pendingSnapshotCountsForTests()).toEqual({});
  });
});

// T-278: the library change-check. On a new time slot a library part first reads a count of its own query and the newest `updatedAt` in the collection; the same
// fingerprint inside the same 6-hour bucket reuses the last build. Times are taken from the start of a 6-hour bucket (also the start of a 900 s slot).
describe("T-278: the library change-check", () => {
  const SIX_HOURS = 21_600_000;
  const SLOT = 900_000; // the library's default TTL
  let B = 0;
  const stamp = (n: number) => new Date(1_765_000_000_000 + n * 1000).toISOString();
  const ids = (r: Out) => r.body.rows.map((d: { id: string }) => d.id);
  const libReads = () => h.state.reads["libraryMatches"] ?? 0;
  beforeEach(() => {
    B = Math.ceil(T0 / SIX_HOURS) * SIX_HOURS;
    for (let i = 0; i < 6; i += 1) h.docs.set(`libraryMatches/m${i}`, { published: i !== 5, eventCode: "2026arli", seasonId: "rebuilt", matchType: "qualification", matchNumber: i, updatedAt: stamp(i) });
  });

  it("a new slot with nothing changed reuses the build: a count and one document instead of the library, marked unchanged", async () => {
    const first = await call("library", "a1", "program=frc", B);
    expect(first.headers.get("x-snapshot-cache")).toBe("MISS");
    expect(first.headers.get("x-snapshot-unchanged")).toBeNull();
    const [reads, builds, checks] = [libReads(), h.state.buildQueries, h.state.checkQueries];
    const next = await call("library", "b1", "program=frc", B + SLOT);
    expect(next.headers.get("x-snapshot-cache")).toBe("MISS");
    expect(next.headers.get("x-snapshot-unchanged")).toBe("1");
    expect(ids(next)).toEqual(ids(first));
    expect(next.body.buildId).toBe(first.body.buildId);
    // the copy was confirmed current now: "Updated just now", and the Refresh throttle counts from the check
    expect(Number(next.headers.get("x-snapshot-built-at"))).toBe(B + SLOT);
    expect(h.state.buildQueries).toBe(builds);
    expect(h.state.checkQueries).toBe(checks + 2);
    expect(libReads()).toBe(reads + 1);
    // within the slot it is a plain HIT again, no check
    const hit = await call("library", "a1", "program=frc", B + SLOT + 60_000);
    expect(hit.headers.get("x-snapshot-cache")).toBe("HIT");
    expect(h.state.checkQueries).toBe(checks + 2);
  });

  it("an edit (a newer updatedAt anywhere in the collection) rebuilds and shows it", async () => {
    await call("library", "a1", "program=frc", B);
    h.docs.set("libraryMatches/m2", { ...h.docs.get("libraryMatches/m2"), matchNumber: 42, updatedAt: stamp(100) });
    const r = await call("library", "a1", "program=frc", B + SLOT);
    expect(r.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(r.body.rows.find((d: { id: string }) => d.id === "m2").data.matchNumber).toBe(42);
  });

  it("an edit to an unpublished match counts too (the stamp is read over the whole collection)", async () => {
    await call("library", "a1", "program=frc", B);
    h.docs.set("libraryMatches/m5", { ...h.docs.get("libraryMatches/m5"), matchNumber: 55, updatedAt: stamp(100) });
    expect((await call("library", "a1", "program=frc", B + SLOT)).headers.get("x-snapshot-unchanged")).toBeNull();
  });

  it("a published, unpublished, added or deleted match changes the count and rebuilds, even with no newer stamp", async () => {
    await call("library", "a1", "program=frc", B);
    h.docs.set("libraryMatches/m5", { ...h.docs.get("libraryMatches/m5"), published: true }); // published by a write that kept the old stamp
    const published = await call("library", "a1", "program=frc", B + SLOT);
    expect(published.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(ids(published)).toContain("m5");
  });

  it("a deleted match changes the count and rebuilds", async () => {
    await call("library", "a1", "program=frc", B);
    h.docs.delete("libraryMatches/m0");
    const deleted = await call("library", "a1", "program=frc", B + SLOT);
    expect(deleted.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(ids(deleted)).not.toContain("m0");
  });

  it("a write that skips the stamp (a console edit) shows at the next 6-hour bucket at the latest", async () => {
    await call("library", "a1", "program=frc", B);
    h.docs.set("libraryMatches/m1", { ...h.docs.get("libraryMatches/m1"), matchNumber: 11 });
    const within = await call("library", "a1", "program=frc", B + SIX_HOURS - SLOT);
    expect(within.headers.get("x-snapshot-unchanged")).toBe("1");
    expect(within.body.rows.find((d: { id: string }) => d.id === "m1").data.matchNumber).toBe(1);
    const nextBucket = await call("library", "a1", "program=frc", B + SIX_HOURS);
    expect(nextBucket.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(nextBucket.body.rows.find((d: { id: string }) => d.id === "m1").data.matchNumber).toBe(11);
  });

  it("Refresh skips the check and reads the library; the next slot never goes back to the older build", async () => {
    await call("library", "a1", "program=frc", B);
    h.docs.set("libraryMatches/m1", { ...h.docs.get("libraryMatches/m1"), matchNumber: 11 }); // no stamp: only a Refresh or the bucket shows it
    const checks = h.state.checkQueries;
    const refreshed = await call("library", "a1", "program=frc&refresh=1", B + 120_000);
    expect(refreshed.headers.get("x-snapshot-cache")).toBe("REBUILD");
    expect(h.state.checkQueries).toBe(checks);
    expect(refreshed.body.rows.find((d: { id: string }) => d.id === "m1").data.matchNumber).toBe(11);
    const nextSlot = await call("library", "a1", "program=frc", B + SLOT);
    expect(nextSlot.body.rows.find((d: { id: string }) => d.id === "m1").data.matchNumber).toBe(11);
    expect(nextSlot.headers.get("x-snapshot-unchanged")).toBeNull();
    // and from then on the check holds again
    expect((await call("library", "a1", "program=frc", B + 2 * SLOT)).headers.get("x-snapshot-unchanged")).toBe("1");
  });

  it("another server instance reuses the build from the shared cache (its own memory is empty)", async () => {
    const first = await call("library", "a1", "program=frc", B);
    resetSnapshotCacheForTests();
    const builds = h.state.buildQueries;
    const next = await call("library", "a2", "program=frc", B + SLOT);
    expect(next.headers.get("x-snapshot-unchanged")).toBe("1");
    expect(next.body.rows).toEqual(first.body.rows);
    expect(h.state.buildQueries).toBe(builds);
  });

  it("a reused build whose chunk has left the shared cache is rebuilt once, not an error", async () => {
    await call("library", "a1", "program=frc", B);
    resetSnapshotCacheForTests();
    expect(dropCacheEntries((key) => key.includes('"chunk"'))).toBeGreaterThan(0);
    const r = await call("library", "a1", "program=frc", B + SLOT);
    expect(r.status).toBe(200);
    expect(r.headers.get("x-snapshot-cache")).toBe("REBUILD");
    expect(ids(r)).toEqual(["m0", "m1", "m2", "m3", "m4"]);
  });

  it("a check Firestore refuses (an index, say) falls back to the plain build: the library is still served", async () => {
    h.state.failCheck = Object.assign(new Error("9 FAILED_PRECONDITION: The query requires an index."), { code: 9 });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await call("library", "a1", "program=frc", B);
    expect(r.status).toBe(200);
    expect(ids(r)).toEqual(["m0", "m1", "m2", "m3", "m4"]);
    const next = await call("library", "a1", "program=frc", B + SLOT);
    expect(next.status).toBe(200);
    expect(next.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("the other program checks each part by its own count: a team's new hand-made match rebuilds its own part only", async () => {
    h.docs.set("programs/ftc/users/f1", { teamId: "FA", displayName: "Fi" });
    h.docs.set("programs/ftc/libraryMatches/api1", { published: true, origin: "api", eventCode: "E1", seasonId: "s", updatedAt: stamp(1) });
    h.docs.set("programs/ftc/libraryMatches/mineA", { published: true, origin: "manual", teamId: "FA", eventCode: "E2", seasonId: "s", updatedAt: stamp(2) });
    await call("library", "f1", "program=ftc&chunk=0", B);
    const unchanged = await call("library", "f1", "program=ftc&chunk=0", B + SLOT);
    expect(unchanged.headers.get("x-snapshot-unchanged")).toBe("1");
    h.docs.set("programs/ftc/libraryMatches/mineA2", { published: true, origin: "manual", teamId: "FA", eventCode: "E2", seasonId: "s", updatedAt: stamp(3) });
    const shared = await call("library", "f1", "program=ftc&chunk=0", B + 2 * SLOT);
    const own = await call("library", "f1", "program=ftc&chunk=1", B + 2 * SLOT);
    expect(shared.headers.get("x-snapshot-unchanged")).toBeNull();
    expect([...shared.body.rows, ...own.body.rows].map((d: { id: string }) => d.id).sort()).toEqual(["api1", "mineA", "mineA2"]);
  });

  it("the meter counts an unchanged slot as `unchanged`, not a miss, and the count query as a read", async () => {
    settings({ readMeterEnabled: true });
    await call("library", "a1", "program=frc", B); // warms the instance with the meter on
    resetServerMeterForTests();
    await call("library", "a1", "program=frc", B + SLOT);
    const c = pendingSnapshotCountsForTests().library;
    expect(c).toMatchObject({ requests: 1, unchanged: 1 });
    expect(c.misses ?? 0).toBe(0);
    const docs = pendingServerCountsForTests()["api~snapshot~library"] ?? {};
    expect(docs["(count queries)"]).toBe(1);
    expect(docs["libraryMatches"]).toBe(1); // the newest stamp
  });
});

describe("responses are private and never stored by a shared HTTP cache", () => {
  it("success and failure both say private, no-store", async () => {
    expect((await call("roster", "a1")).headers.get("cache-control")).toBe("private, no-store");
    expect((await call("roster", null)).headers.get("cache-control")).toBe("private, no-store");
    expect(cacheCalls.misses).toBeGreaterThan(0);
  });
});

// THE QUERY-COUNT HARNESS, SNAPSHOT PATH (read reduction 2a). The same synthetic team as lib/read-counts.test.ts (20 members, 500 library matches), and the competition-hour
// question: 18 devices open the roster and the library inside one cache window. Direct, every device bills the roster (20, one listener per call site before 2a) and the
// library (500) itself; through the snapshot the team's documents are read ONCE per window however many devices ask, plus the one user-document read each request makes.
describe("harness: 18 devices open the roster and the library inside one window", () => {
  it("Firestore documents read on the server, in total", async () => {
    for (let i = 0; i < 20; i += 1) h.docs.set(`users/m${i}`, { teamId: "TH", displayName: `Member ${i}`, role: "match-scout" });
    for (let i = 0; i < 500; i += 1) h.docs.set(`libraryMatches/m${i}`, { published: true, eventCode: `2026ev${i % 20}`, seasonId: "rebuilt", matchType: "qualification", matchNumber: i });
    h.state.reads = {};
    for (let device = 0; device < 18; device += 1) {
      const uid = `m${device}`;
      const roster = await call("roster", uid, "program=frc", T0 + device * 1000);
      const library = await call("library", uid, "program=frc", T0 + device * 1000);
      expect(roster.body.rows).toHaveLength(20);
      expect(library.body.rows).toHaveLength(500);
    }
    // users: 20 for the one roster build + 18 devices x 2 requests' pointer reads; libraryMatches: 500 once
    expect(h.state.reads["users"]).toBe(20 + 18 * 2);
    expect(h.state.reads["libraryMatches"]).toBe(500);
    const total = (h.state.reads["users"] ?? 0) + (h.state.reads["libraryMatches"] ?? 0);
    console.info(`[read-counts] snapshot path, 18 devices, roster + library: ${total} server reads (direct: 18 x (20 + 500) = ${18 * 520}; direct before 2a with three roster call sites: ${18 * (60 + 500)})`);
    expect(total).toBe(556);
  }, 60_000);
});

// READ REDUCTION 2b, the practice-sessions dataset: the team's `practiceSessions` documents as raw `{ id, data }`, both programs, one team each.
describe("the sessions dataset (2b)", () => {
  const ON_SESSIONS = { snapshotSessions: true };
  const seedSessions = () => {
    h.docs.set("practiceSessions/PS-AAA111", { teamId: "TA", uid: "a1", scoutId: "a1", scoutName: "Ana A", kind: "solo", status: "completed", accuracy: 91, startedAt: ts(1_700_000_000_000), createdAt: ts(1_700_000_000_000), libraryMatchId: "m1", alliance: "red" });
    h.docs.set("practiceSessions/PS-BBB222", { teamId: "TA", uid: "a2", kind: "live", status: "in-progress", startedAt: 1_700_000_100_000 });
    h.docs.set("practiceSessions/PS-CCC333", { teamId: "TB", uid: "b1", kind: "solo", status: "completed", startedAt: 1_700_000_200_000 });
    h.docs.set("programs/ftc/users/f1", { teamId: "TA", displayName: "Fay F", role: "match-scout" });
    h.docs.set("programs/ftc/practiceSessions/PS-FTC111", { teamId: "TA", uid: "f1", kind: "solo", status: "completed", libraryMatchId: "x1", alliance: "blue", startedAt: "2026-01-01T00:00:00.000Z" });
    h.docs.set("programs/ftc/practiceSessions/PS-FTC222", { teamId: "TB", uid: "b1", kind: "solo", status: "completed" });
  };

  it("is off until snapshotSessions is turned on, then serves the caller's team only, every kind and status", async () => {
    seedSessions();
    expect((await call("sessions", "a1")).status).toBe(404);
    settings(ON_SESSIONS);
    const r = await call("sessions", "a1");
    expect(r.status).toBe(200);
    expect(r.body.dataset).toBe("sessions");
    expect(r.body.teamId).toBe("TA");
    expect(r.body.rows.map((x: { id: string }) => x.id).sort()).toEqual(["PS-AAA111", "PS-BBB222"]);
  });

  it("the other program reads its own collection, never the root one", async () => {
    seedSessions();
    settings(ON_SESSIONS);
    const r = await call("sessions", "f1", "program=ftc");
    expect(r.status).toBe(200);
    expect(r.body.rows.map((x: { id: string }) => x.id)).toEqual(["PS-FTC111"]);
  });

  it("a person with no team gets 403 `no_team`; a teamId in the query is ignored", async () => {
    seedSessions();
    settings(ON_SESSIONS);
    expect((await call("sessions", "nobody")).status).toBe(403);
    const r = await call("sessions", "a1", "program=frc&teamId=TB");
    expect(r.body.rows.map((x: { id: string }) => x.id)).not.toContain("PS-CCC333");
  });

  it("the team's documents are read once per window however many devices ask; a second team is its own entry", async () => {
    seedSessions();
    settings(ON_SESSIONS);
    for (let i = 0; i < 6; i += 1) await call("sessions", i % 2 === 0 ? "a1" : "a2", "program=frc", T0 + i * 1000);
    expect(h.state.reads["practiceSessions"]).toBe(2);
    await call("sessions", "b1");
    expect(h.state.reads["practiceSessions"]).toBe(3);
  });

  it("the default time to live is 30 minutes and the owner's snapshotTtl overrides it", async () => {
    seedSessions();
    settings(ON_SESSIONS);
    expect((await call("sessions", "a1", "program=frc", T0)).headers.get("x-snapshot-cache")).toBe("MISS");
    expect((await call("sessions", "a1", "program=frc", T0 + 29 * 60_000)).headers.get("x-snapshot-cache")).toBe("HIT");
    expect((await call("sessions", "a1", "program=frc", T0 + 31 * 60_000)).headers.get("x-snapshot-cache")).toBe("MISS");
  });

  it("a failed build says so (500 or 503), never an empty list", async () => {
    seedSessions();
    settings(ON_SESSIONS);
    h.state.failBuild = new Error("boom");
    const r = await call("sessions", "a1");
    expect(r.status).toBeGreaterThanOrEqual(500);
    expect(r.body.ok).toBe(false);
  });

  it("the rows convert to exactly what the browser's own read converts (timestamps survive as the same milliseconds), for both programs", async () => {
    seedSessions();
    settings(ON_SESSIONS);
    const root = await call("sessions", "a1");
    for (const row of root.body.rows as { id: string; data: Record<string, unknown> }[]) {
      const direct = h.docs.get(`practiceSessions/${row.id}`) as Record<string, unknown>;
      // `createdAt` is carried through untouched and no session reader uses it (the Timestamp becomes the same milliseconds); every other field is identical
      const viaRoute = csSessionToPractice(row.id, row.data) as unknown as Record<string, unknown>;
      const viaDirect = csSessionToPractice(row.id, direct) as unknown as Record<string, unknown>;
      expect({ ...viaRoute, createdAt: null }).toEqual({ ...viaDirect, createdAt: null });
      if (direct.createdAt) expect(viaRoute.createdAt).toBe((direct.createdAt as { toMillis: () => number }).toMillis());
    }
    const other = await call("sessions", "f1", "program=ftc");
    expect(ftcDocsToPracticeSessions(other.body.rows)).toEqual(ftcDocsToPracticeSessions([{ id: "PS-FTC111", data: h.docs.get("programs/ftc/practiceSessions/PS-FTC111") as Record<string, unknown> }]));
  });
});

// T-240 (b): the entries dataset (the team's stamped rows, plus the default program's old rows with an empty `teamId`, kept 6 hours) and the flags dataset.
describe("the entries and flags datasets (T-240 (b))", () => {
  const ON_ENTRIES = { snapshotEntries: true, snapshotFlags: true };
  const seedEntries = () => {
    h.docs.set("scouting/s1", { teamId: "TA", scoutId: "a1", scoutName: "Ana A", matchKey: "qm1", createdAt: ts(1_700_000_000_000) });
    h.docs.set("scouting/s2", { teamId: "TA", scoutId: "a2", scoutName: "Al A", matchKey: "qm2" });
    h.docs.set("scouting/old-id", { teamId: "", scoutId: "a1", scoutName: "Someone", matchKey: "qm3" });
    h.docs.set("scouting/old-name", { scoutId: "", scoutName: "Al A", matchKey: "qm4" });
    h.docs.set("scouting/foreign", { teamId: "TB", scoutId: "a1", scoutName: "Ana A", matchKey: "qm5" });
    h.docs.set("scouting/b-own", { teamId: "TB", scoutId: "b1", scoutName: "Bo B", matchKey: "qm6" });
    h.docs.set("scoutingFlagStates/scoutingEntry:s1", { teamId: "TA", entityType: "scoutingEntry", entityId: "s1", manualFlagged: true });
    h.docs.set("scoutingFlagStates/scoutingEntry:b-own", { teamId: "TB", entityType: "scoutingEntry", entityId: "b-own", manualFlagged: true });
    h.docs.set("programs/ftc/users/f1", { teamId: "FA", displayName: "Fay F" });
    h.docs.set("programs/ftc/scoutEntries/e1", { teamId: "FA", uid: "f1", matchNumber: 3 });
    h.docs.set("programs/ftc/scoutEntries/e2", { teamId: "FB", uid: "g1", matchNumber: 4 });
  };
  const ids = (r: Out) => (r.body.rows as { id: string }[]).map((x) => x.id);
  /** Every chunk of the answer, as the browser joins them (each part is its own chunk). */
  const whole = async (dataset: string, uid: string, program = "frc", at = T0) => {
    const first = await call(dataset, uid, `program=${program}&chunk=0`, at);
    const rows = [...(first.body.rows ?? [])];
    for (let i = 1; i < (first.body.chunks ?? 1); i += 1) rows.push(...(await call(dataset, uid, `program=${program}&chunk=${i}`, at)).body.rows);
    return { first, rows: rows as { id: string; data: Record<string, unknown> }[] };
  };

  it("is off until snapshotEntries is on; then the caller's team's rows, then its legacy rows found by scoutId and by name, never another team's", async () => {
    seedEntries();
    expect((await call("entries", "a1")).status).toBe(404);
    settings(ON_ENTRIES);
    const { first, rows } = await whole("entries", "a1");
    expect(first.status).toBe(200);
    expect(first.body.teamId).toBe("TA");
    expect(first.body.chunks).toBe(2); // the stamped part, then the legacy part
    const got = rows.map((x) => x.id);
    expect(got.slice(0, 2).sort()).toEqual(["s1", "s2"]);
    expect(got.slice(2).sort()).toEqual(["old-id", "old-name"]);
    expect(got).not.toContain("foreign");
    expect(got).not.toContain("b-own");
    expect(rows.find((x) => x.id === "s1")?.data.createdAt).toBe(1_700_000_000_000);
  });

  it("the legacy part is kept 6 hours while the stamped part follows the entries TTL (30 minutes)", async () => {
    seedEntries();
    settings(ON_ENTRIES);
    await whole("entries", "a1", "frc", T0);
    h.state.reads = {};
    await whole("entries", "a1", "frc", T0 + 31 * 60_000);
    expect(h.state.reads.scouting).toBe(2); // only the two stamped rows were read again; the legacy queries did not run
    expect(usersRead()).toBe(2); // the caller's own user document (the team pointer) once per chunk request, never the roster
  });

  it("the other program reads its own entry collection and has no legacy part and no flags dataset", async () => {
    seedEntries();
    settings(ON_ENTRIES);
    const r = await call("entries", "f1", "program=ftc");
    expect(r.status).toBe(200);
    expect(ids(r)).toEqual(["e1"]);
    const flags = await call("flags", "f1", "program=ftc");
    expect(flags.status).toBe(404);
    expect(flags.body.code).toBe("snapshot_not_available");
  });

  it("the flags dataset is the caller's team's flag-state documents", async () => {
    seedEntries();
    expect((await call("flags", "a1")).status).toBe(404);
    settings(ON_ENTRIES);
    const r = await call("flags", "a1");
    expect(r.status).toBe(200);
    expect(ids(r)).toEqual(["scoutingEntry:s1"]);
  });

  it("a person with no team gets 403 `no_team`; a failed build says so, never an empty list", async () => {
    seedEntries();
    settings(ON_ENTRIES);
    expect((await call("entries", "nobody")).status).toBe(403);
    h.state.failBuild = new Error("boom");
    const r = await call("entries", "a2");
    expect(r.status).toBeGreaterThanOrEqual(500);
    expect(r.body.ok).toBe(false);
  });
});

// T-281: the flags change-check (the T-278 mechanism). On a new time slot the flags part reads the team's count and the newest `updatedAt` in the collection.
describe("T-281: the flags change-check", () => {
  const SIX_HOURS = 21_600_000;
  const SLOT = 600_000; // the flags' default TTL
  let B = 0;
  const flagReads = () => h.state.reads["scoutingFlagStates"] ?? 0;
  const ids = (r: Out) => (r.body.rows as { id: string }[]).map((x) => x.id).sort();
  beforeEach(() => {
    B = Math.ceil(T0 / SIX_HOURS) * SIX_HOURS;
    settings({ snapshotFlags: true });
    for (let i = 0; i < 4; i += 1) h.docs.set(`scoutingFlagStates/scoutingEntry:a${i}`, { teamId: "TA", entityType: "scoutingEntry", entityId: `a${i}`, manualFlagged: true, updatedAt: 1_765_000_000_000 + i });
    h.docs.set("scoutingFlagStates/scoutingEntry:b0", { teamId: "TB", entityType: "scoutingEntry", entityId: "b0", manualFlagged: true, updatedAt: 1_765_000_000_010 });
  });

  it("a new slot with nothing changed reuses the build for 2 checks and 1 document, marked unchanged", async () => {
    const first = await call("flags", "a1", "program=frc", B);
    expect(first.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(ids(first)).toEqual(["scoutingEntry:a0", "scoutingEntry:a1", "scoutingEntry:a2", "scoutingEntry:a3"]);
    const [reads, builds, checks] = [flagReads(), h.state.buildQueries, h.state.checkQueries];
    const next = await call("flags", "a2", "program=frc", B + SLOT);
    expect(next.headers.get("x-snapshot-unchanged")).toBe("1");
    expect(ids(next)).toEqual(ids(first));
    expect(h.state.buildQueries).toBe(builds);
    expect(h.state.checkQueries).toBe(checks + 2);
    expect(flagReads()).toBe(reads + 1);
  });

  it("an edit with a newer stamp rebuilds and shows it", async () => {
    await call("flags", "a1", "program=frc", B);
    h.docs.set("scoutingFlagStates/scoutingEntry:a1", { ...h.docs.get("scoutingFlagStates/scoutingEntry:a1"), manualFlagged: false, updatedAt: 1_765_000_000_100 });
    const r = await call("flags", "a1", "program=frc", B + SLOT);
    expect(r.headers.get("x-snapshot-unchanged")).toBeNull();
    expect((r.body.rows as { id: string; data: Record<string, unknown> }[]).find((x) => x.id === "scoutingEntry:a1")?.data.manualFlagged).toBe(false);
  });

  it("a new or removed flag state changes the team's count and rebuilds, even with no newer stamp", async () => {
    await call("flags", "a1", "program=frc", B);
    h.docs.set("scoutingFlagStates/scoutingEntry:a9", { teamId: "TA", entityType: "scoutingEntry", entityId: "a9", manualFlagged: true });
    const added = await call("flags", "a1", "program=frc", B + SLOT);
    expect(added.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(ids(added)).toContain("scoutingEntry:a9");
    // two removed: one would bring the count back to the first build's with the same newest stamp (the known limit of an unstamped add; this app's writers stamp)
    h.docs.delete("scoutingFlagStates/scoutingEntry:a0");
    h.docs.delete("scoutingFlagStates/scoutingEntry:a1");
    const removed = await call("flags", "a1", "program=frc", B + 2 * SLOT);
    expect(removed.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(ids(removed)).not.toContain("scoutingEntry:a0");
  });

  it("a write without the stamp (the main site, the console) shows at the next 6-hour bucket at the latest", async () => {
    await call("flags", "a1", "program=frc", B);
    h.docs.set("scoutingFlagStates/scoutingEntry:a2", { ...h.docs.get("scoutingFlagStates/scoutingEntry:a2"), manualFlagged: false });
    expect((await call("flags", "a1", "program=frc", B + SLOT)).headers.get("x-snapshot-unchanged")).toBe("1");
    const later = await call("flags", "a1", "program=frc", B + SIX_HOURS);
    expect(later.headers.get("x-snapshot-unchanged")).toBeNull();
    expect((later.body.rows as { id: string; data: Record<string, unknown> }[]).find((x) => x.id === "scoutingEntry:a2")?.data.manualFlagged).toBe(false);
  });

  it("each team keeps its own build; another team's stamped edit only costs a rebuild", async () => {
    await call("flags", "a1", "program=frc", B);
    h.docs.set("scoutingFlagStates/scoutingEntry:b0", { ...h.docs.get("scoutingFlagStates/scoutingEntry:b0"), manualFlagged: false, updatedAt: 1_765_000_000_200 });
    const r = await call("flags", "a1", "program=frc", B + SLOT);
    expect(r.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(ids(r)).not.toContain("scoutingEntry:b0");
  });

  it("a check Firestore refuses falls back to a full build", async () => {
    await call("flags", "a1", "program=frc", B);
    h.state.failCheck = new Error("FAILED_PRECONDITION: index");
    const r = await call("flags", "a1", "program=frc", B + SLOT);
    expect(r.status).toBe(200);
    expect(r.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(ids(r)).toHaveLength(4);
  });
});

// T-280: the roster change-check. On a new time slot the roster part reads the team's user count and newest `rosterChangedAt` (and, with the memberships switch on,
// the same for its memberships) and reuses the last build while nothing changed inside the 6-hour bucket.
describe("T-280: the roster change-check", () => {
  const SIX_HOURS = 21_600_000;
  const SLOT = 120_000; // the roster's default TTL
  let B = 0;
  const uids = (r: Out) => (r.body.rows as { uid: string }[]).map((m) => m.uid).sort();
  const nameOf = (r: Out, uid: string) => (r.body.rows as { uid: string; name: string }[]).find((m) => m.uid === uid)?.name;
  const stamped = (path: string, patch: Record<string, unknown>, at: number) => h.docs.set(path, { ...h.docs.get(path), ...patch, rosterChangedAt: at });
  beforeEach(() => {
    B = Math.ceil(T0 / SIX_HOURS) * SIX_HOURS;
    stamped("users/a1", {}, 1_765_000_000_000);
    stamped("users/a2", {}, 1_765_000_000_001);
  });

  it("a new slot with nothing changed reuses the build: no member list read, marked unchanged", async () => {
    const first = await call("roster", "a1", "program=frc", B);
    expect(first.headers.get("x-snapshot-unchanged")).toBeNull();
    const builds = h.state.buildQueries;
    const next = await call("roster", "a2", "program=frc", B + SLOT);
    expect(next.headers.get("x-snapshot-unchanged")).toBe("1");
    expect(uids(next)).toEqual(uids(first));
    expect(h.state.buildQueries).toBe(builds);
  });

  it("a stamped edit (a rename, a role change) rebuilds at the next slot and shows it", async () => {
    await call("roster", "a1", "program=frc", B);
    stamped("users/a2", { displayName: "Al Renamed" }, 1_765_000_000_100);
    const r = await call("roster", "a1", "program=frc", B + SLOT);
    expect(r.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(nameOf(r, "a2")).toBe("Al Renamed");
  });

  it("a join or a leave changes the team's count and rebuilds, even with no newer stamp", async () => {
    await call("roster", "a1", "program=frc", B);
    h.docs.set("users/a5", { teamId: "TA", displayName: "New A5" });
    const joined = await call("roster", "a1", "program=frc", B + SLOT);
    expect(joined.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(uids(joined)).toContain("a5");
    h.docs.set("users/a5", { displayName: "New A5", teamId: "" });
    h.docs.set("users/a2", { ...h.docs.get("users/a2"), teamId: "" });
    const left = await call("roster", "a1", "program=frc", B + 2 * SLOT);
    expect(left.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(uids(left)).toEqual(["a1"]);
  });

  it("another team's stamped edit does not rebuild this team's roster (the stamp is read per team)", async () => {
    await call("roster", "a1", "program=frc", B);
    stamped("users/b1", { displayName: "Bo Renamed" }, 1_765_000_000_500);
    expect((await call("roster", "a1", "program=frc", B + SLOT)).headers.get("x-snapshot-unchanged")).toBe("1");
  });

  it("memberships ON: a membership edit, a membership ending and the switch itself each rebuild", async () => {
    settings({ membershipsEnabled: true });
    h.docs.set("memberships/a3_TA", { uid: "a3", teamId: "TA", name: "Member A3", status: "active", origin: "verified", role: "pit-scout", joinedAt: 5, rosterChangedAt: 1_765_000_000_000 });
    h.docs.set("users/a3", { teamId: "TC", displayName: "A3 elsewhere" });
    const first = await call("roster", "a1", "program=frc", B);
    expect(uids(first)).toEqual(["a1", "a2", "a3"]);
    expect((await call("roster", "a1", "program=frc", B + SLOT)).headers.get("x-snapshot-unchanged")).toBe("1");
    stamped("memberships/a3_TA", { name: "Member A3 Renamed" }, 1_765_000_000_200);
    const renamed = await call("roster", "a1", "program=frc", B + 2 * SLOT);
    expect(renamed.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(nameOf(renamed, "a3")).toBe("Member A3 Renamed");
    stamped("memberships/a3_TA", { status: "past" }, 1_765_000_000_300);
    const ended = await call("roster", "a1", "program=frc", B + 3 * SLOT);
    expect(uids(ended)).toEqual(["a1", "a2"]);
    settings({ membershipsEnabled: false });
    expect((await call("roster", "a1", "program=frc", B + 4 * SLOT)).headers.get("x-snapshot-unchanged")).toBeNull();
  });

  it("a write without the stamp (the main site, the console) shows at the next 6-hour bucket at the latest", async () => {
    await call("roster", "a1", "program=frc", B);
    h.docs.set("users/a2", { ...h.docs.get("users/a2"), displayName: "Unstamped" });
    expect((await call("roster", "a1", "program=frc", B + SLOT)).headers.get("x-snapshot-unchanged")).toBe("1");
    const later = await call("roster", "a1", "program=frc", B + SIX_HOURS);
    expect(later.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(nameOf(later, "a2")).toBe("Unstamped");
  });

  it("without the composite index (Firestore refuses the stamp query) the roster builds in full, as before", async () => {
    await call("roster", "a1", "program=frc", B);
    h.state.failCheck = new Error("FAILED_PRECONDITION: The query requires an index");
    const builds = h.state.buildQueries;
    const r = await call("roster", "a1", "program=frc", B + SLOT);
    expect(r.status).toBe(200);
    expect(r.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(h.state.buildQueries).toBeGreaterThan(builds);
    expect(uids(r)).toEqual(["a1", "a2"]);
  });

  it("FTC checks its own collections", async () => {
    h.docs.set("programs/ftc/users/f1", { teamId: "FA", name: "Fay F", primaryRole: "match-scout", secondaryRoles: [], isAdmin: false, isOwner: false, rosterChangedAt: 1_765_000_000_000 });
    h.docs.set("programs/ftc/users/f2", { teamId: "FA", name: "Fin F", primaryRole: "match-scout", secondaryRoles: [], isAdmin: false, isOwner: false, rosterChangedAt: 1_765_000_000_001 });
    const first = await call("roster", "f1", "program=ftc", B);
    expect(first.status).toBe(200);
    expect((await call("roster", "f1", "program=ftc", B + SLOT)).headers.get("x-snapshot-unchanged")).toBe("1");
    stamped("programs/ftc/users/f2", { name: "Fin Renamed" }, 1_765_000_000_100);
    const r = await call("roster", "f1", "program=ftc", B + 2 * SLOT);
    expect(r.headers.get("x-snapshot-unchanged")).toBeNull();
    expect(nameOf(r, "f2")).toBe("Fin Renamed");
  });
});
