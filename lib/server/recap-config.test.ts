import { beforeEach, describe, expect, it } from "vitest";
import { PROGRAMS } from "@/config/programs";
import type { ProgramId } from "@/config/programs/types";
import { canonicalEventKey } from "@/lib/events/event-key";
import { programPath } from "@/lib/firebase/paths";
import { recapConfigFlow, recapConfigPath, type RecapConfigInput } from "@/lib/server/recap-config";
import { FakeFirestore } from "@/lib/server/test-support/fake-firestore";
import type { Actor } from "@/lib/server/membership-flows";

// One suite for BOTH programs: fixtures come from the program's own config (field names, paths), the assertions are the same.

const NOW = 1_700_000_000_000;
let fake: FakeFirestore;
const db = () => fake.asFirestore();
const actor = (uid: string, over: Partial<Actor> = {}): Actor => ({ uid, name: `Token ${uid}`, email: null, isPlatformOwner: false, ...over });

function kit(program: ProgramId) {
  const m = PROGRAMS[program].membership;
  const f = m.userFields;
  const path = (name: string, id: string) => `${programPath(program, name)}/${id}`;
  const userDoc = (teamId: string, role = "match-scout", over: Record<string, unknown> = {}) => ({
    [m.nameFields[0]]: "Profile Name",
    teamId,
    [f.role]: role,
    ...(f.roles ? { [f.roles]: [role] } : {}),
    [f.secondaryRoles]: [],
    [f.isAdmin]: false,
    [f.isOwner]: false,
    ...over,
  });
  const seedTeam = (id: string, over: Record<string, unknown> = {}) => fake.seed(path("teams", id), { name: `T ${id}`, ...over });
  const seedUser = (uid: string, doc: Record<string, unknown>) => fake.seed(path("users", uid), doc);
  const canon = (key: string) => canonicalEventKey(PROGRAMS[program].event.keyShape, key);
  const stored = (teamId: string) => fake.read(recapConfigPath(program, teamId)) as Record<string, unknown> | undefined;
  const audit = () => fake.ids(programPath(program, "auditLog")).map((id) => fake.read(`${programPath(program, "auditLog")}/${id}`) as Record<string, unknown>);
  return { f, userDoc, seedTeam, seedUser, canon, stored, audit };
}

beforeEach(() => {
  fake = new FakeFirestore();
});

describe.each(["frc", "ftc"] as const)("recap awards and dates (%s)", (program) => {
  const k = () => kit(program);
  const call = (who: string, input: Omit<RecapConfigInput, "program">, a: Partial<Actor> = {}) => recapConfigFlow(db(), actor(who, a), { program, ...input }, NOW);
  const award = (over: Record<string, unknown> = {}) => ({ id: "a1", title: "Judges' Award", eventKey: "E1", judgeAwardId: null, people: ["u9"], ...over });
  const save = (over: Record<string, unknown> = {}) => ({ action: "save", expectedVersion: 0, awards: [award()], recapDates: { E1: "2026-03-10" }, ...over });

  function setup() {
    const x = k();
    x.seedTeam("T1");
    x.seedTeam("T2");
    x.seedUser("admin", x.userDoc("T1", "match-scout", { [x.f.isAdmin]: true }));
    x.seedUser("judge", x.userDoc("T1", "judge-awards"));
    x.seedUser("coach", x.userDoc("T1", "team-coach"));
    x.seedUser("scout", x.userDoc("T1", "match-scout"));
    x.seedUser("other", x.userDoc("T2", "match-scout", { [x.f.isAdmin]: true }));
    x.seedUser("noteam", x.userDoc("", "match-scout"));
    return x;
  }

  it("needs a program and a known action", async () => {
    setup();
    expect((await recapConfigFlow(db(), actor("scout"), { action: "read" }, NOW)).status).toBe(400);
    expect((await recapConfigFlow(db(), actor("scout"), { program: "zzz", action: "read" }, NOW)).status).toBe(400);
    expect((await call("scout", { action: "delete" })).body).toMatchObject({ code: "invalid_action" });
  });

  it("a member reads the awards (none yet) and may not edit; a person with no team gets none", async () => {
    setup();
    expect((await call("scout", { action: "read" })).body).toMatchObject({ ok: true, teamId: "T1", canEdit: false, config: { version: 0, awards: [], recapDates: {} } });
    expect((await call("noteam", { action: "read" })).body).toMatchObject({ ok: true, teamId: null, canEdit: false });
    expect((await call("ghost", { action: "read" })).body).toMatchObject({ ok: true, teamId: null, canEdit: false });
  });

  it("only a Judge Book editor saves: an admin, a Judge Awards member and a coach can; a scout and a person with no team cannot", async () => {
    const x = setup();
    expect((await call("scout", save())).status).toBe(403);
    expect((await call("noteam", save())).status).toBe(403);
    expect(x.stored("T1")).toBeUndefined();
    for (const [who, version] of [["admin", 0], ["judge", 1], ["coach", 2]] as const) {
      const res = await call(who, save({ expectedVersion: version }));
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ ok: true, teamId: "T1", canEdit: true, config: { version: version + 1, updatedBy: who } });
    }
  });

  it("saves for the caller's own team only (never a team named in the request), canonicalises the event, and a teammate then reads it", async () => {
    const x = setup();
    const res = await call("admin", { ...save({ awards: [award({ eventKey: " E1 " })] }), teamId: "T2" } as Omit<RecapConfigInput, "program">);
    expect(res.status).toBe(200);
    expect(x.stored("T1")).toMatchObject({ version: 1, updatedBy: "admin", updatedAt: NOW });
    expect(x.stored("T2")).toBeUndefined();
    const key = x.canon("E1");
    expect(x.stored("T1")?.awards).toEqual([{ id: "a1", title: "Judges' Award", eventKey: key, judgeAwardId: null, people: ["u9"] }]);
    expect(x.stored("T1")?.recapDates).toEqual({ [key]: "2026-03-10" });
    expect((await call("scout", { action: "read" })).body).toMatchObject({ teamId: "T1", canEdit: false, config: { version: 1, awards: [{ title: "Judges' Award" }] } });
    expect((await call("other", { action: "read" })).body).toMatchObject({ teamId: "T2", config: { version: 0, awards: [] } });
  });

  it("writes one audit entry with counts only (no title, no person)", async () => {
    const x = setup();
    await call("admin", save());
    const entries = x.audit();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ teamId: "T1", uid: "admin", action: "edit-recap-awards", after: { version: 1, awards: 1, dates: 1 } });
    expect(JSON.stringify(entries[0])).not.toContain("Judges");
    expect(JSON.stringify(entries[0])).not.toContain("u9");
  });

  it("a stale version is a 409 with the stored document and changes nothing", async () => {
    const x = setup();
    await call("admin", save());
    const res = await call("judge", save({ awards: [award({ title: "Overwritten" })] }));
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: "conflict", config: { version: 1 } });
    expect(x.stored("T1")?.awards).toEqual([expect.objectContaining({ title: "Judges' Award" })]);
    expect(x.audit()).toHaveLength(1);
  });

  it("refuses an invalid submission before writing anything", async () => {
    const x = setup();
    expect((await call("admin", save({ expectedVersion: -1 }))).body).toMatchObject({ code: "invalid_version" });
    expect((await call("admin", save({ awards: [award({ title: "" })] }))).body).toMatchObject({ code: "invalid_title" });
    expect((await call("admin", save({ awards: [award({ judgeAwardId: "inspire", eventKey: null })] }))).body).toMatchObject({ code: "judge_award_needs_event" });
    expect((await call("admin", save({ recapDates: { E1: "soon" } }))).body).toMatchObject({ code: "invalid_date" });
    expect(x.stored("T1")).toBeUndefined();
    expect(x.audit()).toHaveLength(0);
  });
});
