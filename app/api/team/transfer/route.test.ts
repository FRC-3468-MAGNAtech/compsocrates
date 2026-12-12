import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/lib/server/test-support/fake-firestore";
import { resetMembershipsEnabledCache } from "@/lib/server/team-settings";

// Token verification, the Admin SDK and the mailer are mocked: this is the route's own rule, which program's documents a transfer reads and writes.
const mocks = vi.hoisted(() => ({ verify: vi.fn(), db: vi.fn(), getUser: vi.fn(), send: vi.fn() }));
vi.mock("@/lib/server/require-user", () => ({ verifyBearerToken: mocks.verify, serverSignInProblem: () => null }));
vi.mock("@/lib/firebase/admin", () => ({ getAdminFirestore: mocks.db, getAdminAuth: () => ({ getUser: mocks.getUser }) }));
vi.mock("@/lib/server/email", () => ({ appBaseUrl: () => "https://app.test", sendEmail: mocks.send }));
vi.mock("@/lib/server/owner-admin", () => ({ isPlatformOwnerToken: (d: { platformOwner?: boolean }) => d.platformOwner === true }));

import { POST } from "@/app/api/team/transfer/route";

const nowSeconds = () => Math.floor(Date.now() / 1000);
const call = (body: Record<string, unknown>) => POST(new Request("http://localhost/api/team/transfer", { method: "POST", headers: { authorization: "Bearer x" }, body: JSON.stringify(body) }));
const json = async (r: Response) => (await r.json()) as Record<string, unknown>;
const as = (uid: string, extra: Record<string, unknown> = {}) => mocks.verify.mockResolvedValue({ uid, email: `${uid}@example.org`, email_verified: true, auth_time: nowSeconds(), ...extra });
/** A pending transfer as the server stores it, with plain numbers (the fake store cannot hold a Timestamp). */
const pending = (fromUid: string, toUid: string, over: Record<string, unknown> = {}) => ({ id: "tr1", fromUid, fromName: "Olive", toUid, toName: "Ada", requestedAt: Date.now() - 1000, expiresAt: Date.now() + 86_400_000, ...over });

let fake: FakeFirestore;

/** An FTC account: `owner` owns team t1 (`ownerUid`), `ada` is an admin, `sam` is not. */
const seedFtc = (team: Record<string, unknown> = {}) => {
  fake.seed("programs/ftc/teams/t1", { number: 35794, name: "Robo", ownerUid: "owner", ...team });
  fake.seed("programs/ftc/users/owner", { name: "Olive", email: "owner@example.org", teamId: "t1", isAdmin: true, isOwner: true });
  fake.seed("programs/ftc/users/ada", { name: "Ada", teamId: "t1", isAdmin: true, isOwner: false });
  fake.seed("programs/ftc/users/sam", { name: "Sam", teamId: "t1", isAdmin: false, isOwner: false });
};
/** The same account in FRC: CS field names (`verifiedOwnerId`, `isTeamAdmin`, string team number). */
const seedFrc = (team: Record<string, unknown> = {}) => {
  fake.seed("teams/t1", { teamNumber: "3468", teamName: "Magna", verifiedOwnerId: "owner", ...team });
  fake.seed("users/owner", { displayName: "Olive", teamId: "t1", isTeamAdmin: true, isOwner: true });
  fake.seed("users/ada", { displayName: "Ada", teamId: "t1", isTeamAdmin: true, isOwner: false });
};

beforeEach(() => {
  fake = new FakeFirestore();
  resetMembershipsEnabledCache();
  mocks.verify.mockReset();
  mocks.send.mockReset().mockResolvedValue(undefined);
  mocks.db.mockReset().mockImplementation(() => fake.asFirestore());
  mocks.getUser.mockReset().mockImplementation(async (uid: string) => ({ uid, email: `${uid}@example.org`, emailVerified: true }));
});

describe("POST /api/team/transfer: program", () => {
  it("answers 401 without a valid token", async () => {
    mocks.verify.mockResolvedValue(null);
    expect((await call({ action: "cancel" })).status).toBe(401);
  });

  it("an unknown program is a 400 and nothing is read", async () => {
    as("owner");
    const res = await call({ program: "nope", action: "cancel" });
    expect(res.status).toBe(400);
    expect((await json(res)).code).toBe("unknown_program");
  });

  it("an account of one program is not a team of the other", async () => {
    seedFrc();
    as("owner");
    const res = await call({ program: "ftc", action: "request", toUid: "ada", confirm: "3468" });
    expect(res.status).toBe(403);
    expect((await json(res)).code).toBe("no-team");
  });
});

describe("POST /api/team/transfer: FTC", () => {
  it("request: the owner offers it to an admin; the request lives on the FTC team and the audit entry in the FTC log", async () => {
    seedFtc();
    as("owner");
    const res = await call({ program: "ftc", action: "request", toUid: "ada", confirm: "35794" });
    expect(res.status).toBe(200);
    const stored = fake.read("programs/ftc/teams/t1")?.pendingTransfer as Record<string, unknown>;
    expect(stored).toMatchObject({ fromUid: "owner", toUid: "ada", fromName: "Olive", toName: "Ada" });
    expect(fake.ids("programs/ftc/auditLog")).toHaveLength(1);
    expect(fake.ids("auditLog")).toHaveLength(0);
    expect(mocks.send.mock.calls[0][0].text).toContain("https://app.test/ftc/team-settings");
  });

  it("request: only the owner may start one, only to an admin, with the team number typed", async () => {
    seedFtc();
    as("ada");
    expect((await json(await call({ program: "ftc", action: "request", toUid: "owner", confirm: "35794" }))).code).toBe("not-owner");
    as("owner");
    expect((await json(await call({ program: "ftc", action: "request", toUid: "sam", confirm: "35794" }))).code).toBe("not-admin");
    expect((await json(await call({ program: "ftc", action: "request", toUid: "ada", confirm: "1" }))).code).toBe("bad-confirmation");
    expect(fake.read("programs/ftc/teams/t1")?.pendingTransfer).toBeUndefined();
  });

  it("request: an FRC admin flag on the FTC user document does not make an admin", async () => {
    seedFtc();
    fake.seed("programs/ftc/users/sam", { name: "Sam", teamId: "t1", isAdmin: false, isTeamAdmin: true });
    as("owner");
    expect((await json(await call({ program: "ftc", action: "request", toUid: "sam", confirm: "35794" }))).code).toBe("not-admin");
  });

  it("accept: ownerUid moves, the new owner is an admin, the old owner stays one; nothing in FRC changes", async () => {
    seedFtc({ pendingTransfer: pending("owner", "ada") });
    fake.seed("users/ada", { displayName: "Ada", teamId: "t1", isTeamAdmin: true });
    as("ada");
    const res = await call({ program: "ftc", action: "accept" });
    expect(res.status).toBe(200);
    const team = fake.read("programs/ftc/teams/t1")!;
    expect(team.ownerUid).toBe("ada");
    expect(team.pendingTransfer).toBeUndefined();
    expect(team.verifiedOwnerId).toBeUndefined();
    expect(fake.read("programs/ftc/users/ada")).toMatchObject({ isOwner: true, isAdmin: true });
    expect(fake.read("programs/ftc/users/owner")).toMatchObject({ isOwner: false, isAdmin: true });
    expect(fake.read("users/ada")).toEqual({ displayName: "Ada", teamId: "t1", isTeamAdmin: true });
    const [entry] = fake.ids("programs/ftc/auditLog").map((id) => fake.read(`programs/ftc/auditLog/${id}`)!);
    expect(entry).toMatchObject({ teamId: "t1", uid: "ada", action: "transfer-ownership", before: { ownerUid: "owner" }, after: { ownerUid: "ada" } });
    expect(mocks.send.mock.calls[0][0].text).toContain("https://app.test/ftc/team-settings");
  });

  it("accept: only the person it is addressed to, and not after it expired", async () => {
    seedFtc({ pendingTransfer: pending("owner", "ada") });
    as("sam");
    expect((await json(await call({ program: "ftc", action: "accept" }))).code).toBe("not-recipient");
    seedFtc({ pendingTransfer: pending("owner", "ada", { expiresAt: Date.now() - 1 }) });
    as("ada");
    expect((await json(await call({ program: "ftc", action: "accept" }))).code).toBe("expired");
    expect(fake.read("programs/ftc/teams/t1")?.ownerUid).toBe("owner");
  });

  it("accept: refused when the owner changed since the request was made", async () => {
    seedFtc({ ownerUid: "sam", pendingTransfer: pending("owner", "ada") });
    as("ada");
    const res = await call({ program: "ftc", action: "accept" });
    expect(res.status).toBe(409);
    expect((await json(res)).code).toBe("stale");
    expect(fake.read("programs/ftc/teams/t1")?.ownerUid).toBe("sam");
  });

  it("decline and cancel clear the request and change no owner", async () => {
    seedFtc({ pendingTransfer: pending("owner", "ada") });
    as("ada");
    expect((await call({ program: "ftc", action: "decline" })).status).toBe(200);
    expect(fake.read("programs/ftc/teams/t1")).toMatchObject({ ownerUid: "owner" });
    expect(fake.read("programs/ftc/teams/t1")?.pendingTransfer).toBeUndefined();

    seedFtc({ pendingTransfer: pending("owner", "ada") });
    as("sam");
    expect((await json(await call({ program: "ftc", action: "cancel" }))).code).toBe("not-allowed");
    as("owner");
    expect((await call({ program: "ftc", action: "cancel" })).status).toBe(200);
    expect(fake.read("programs/ftc/teams/t1")?.pendingTransfer).toBeUndefined();
    expect(fake.read("programs/ftc/teams/t1")?.ownerUid).toBe("owner");
  });

  it("with memberships on, the new owner's FTC membership becomes verified owner and the old owner keeps admin", async () => {
    fake.seed("appSettings/global", { membershipsEnabled: true });
    seedFtc({ pendingTransfer: pending("owner", "ada") });
    fake.seed("programs/ftc/memberships/t1_owner", { uid: "owner", teamId: "t1", role: "lead-scout", roles: ["lead-scout"], secondaryRoles: [], isAdmin: true, isOwner: true, fieldTeamIds: null, name: "Olive", status: "active", origin: "verified", joinedAt: 1, leftAt: null, endedBy: null, updatedAt: 1 });
    as("ada");
    expect((await call({ program: "ftc", action: "accept" })).status).toBe(200);
    expect(fake.read("programs/ftc/memberships/t1_owner")).toMatchObject({ isOwner: false, isAdmin: true });
    expect(fake.read("programs/ftc/memberships/t1_ada")).toMatchObject({ origin: "verified", isOwner: true, isAdmin: true, status: "active" });
    expect(fake.ids("memberships")).toHaveLength(0);
  });
});

describe("POST /api/team/transfer: FRC is unchanged", () => {
  it("without a program the default program's documents and CS field names are used", async () => {
    seedFrc({ pendingTransfer: pending("owner", "ada") });
    as("ada");
    const res = await call({ action: "accept" });
    expect(res.status).toBe(200);
    expect(fake.read("teams/t1")).toMatchObject({ verifiedOwnerId: "ada" });
    expect(fake.read("teams/t1")?.pendingTransfer).toBeUndefined();
    expect(fake.read("teams/t1")?.ownerUid).toBeUndefined();
    expect(fake.read("users/ada")).toMatchObject({ isOwner: true, isTeamAdmin: true });
    expect(fake.read("users/owner")).toMatchObject({ isOwner: false, isTeamAdmin: true });
    expect(fake.ids("auditLog")).toHaveLength(1);
    expect([...fake.store.keys()].some((k) => k.startsWith("programs/"))).toBe(false);
  });

  it("an explicit frc program does the same, and the legacy coach role still counts as an admin", async () => {
    seedFrc();
    fake.seed("users/coach", { displayName: "Cy", teamId: "t1", role: "Coach" });
    as("owner");
    expect((await call({ program: "frc", action: "request", toUid: "coach", confirm: "3468" })).status).toBe(200);
    expect(fake.read("teams/t1")?.pendingTransfer).toMatchObject({ fromUid: "owner", toUid: "coach" });
    expect(mocks.send.mock.calls[0][0].text).toContain("https://app.test/frc/team-settings");
  });
});

describe("POST /api/team/transfer: force (platform owner)", () => {
  const force = (over: Record<string, unknown> = {}) => call({ program: "ftc", action: "force", teamId: "t1", toUid: "ada", confirm: "35794", reason: "The owner left the team.", ...over });

  it("moves an FTC account's ownership and logs it in the FTC team log and the FTC platform log", async () => {
    seedFtc({ pendingTransfer: pending("owner", "sam") });
    as("root", { platformOwner: true });
    const res = await force();
    expect(res.status).toBe(200);
    expect(fake.read("programs/ftc/teams/t1")).toMatchObject({ ownerUid: "ada" });
    expect(fake.read("programs/ftc/teams/t1")?.pendingTransfer).toBeUndefined();
    expect(fake.read("programs/ftc/users/ada")).toMatchObject({ isOwner: true, isAdmin: true });
    expect(fake.read("programs/ftc/users/owner")).toMatchObject({ isOwner: false, isAdmin: true });
    const team = fake.ids("programs/ftc/auditLog").map((id) => fake.read(`programs/ftc/auditLog/${id}`)!);
    expect(team).toHaveLength(1);
    expect(team[0]).toMatchObject({ action: "force-transfer-ownership", before: { ownerUid: "owner" }, after: { ownerUid: "ada" } });
    const platform = fake.ids("programs/ftc/platformAuditLog").map((id) => fake.read(`programs/ftc/platformAuditLog/${id}`)!);
    expect(platform[0]).toMatchObject({ action: "force-transfer-ownership", details: { teamId: "t1", toUid: "ada", fromUid: "owner", program: "ftc" } });
    expect(fake.ids("platformAuditLog")).toHaveLength(0);
  });

  it("is refused for anyone who is not a platform owner, or without a recent sign-in, or without a reason", async () => {
    seedFtc();
    as("owner");
    expect((await json(await force())).code).toBe("not-platform-owner");
    as("root", { platformOwner: true, auth_time: nowSeconds() - 3600 });
    expect((await json(await force())).code).toBe("reauth-required");
    as("root", { platformOwner: true });
    expect((await json(await force({ reason: "" }))).code).toBe("reason-required");
    expect(fake.read("programs/ftc/teams/t1")?.ownerUid).toBe("owner");
  });
});
