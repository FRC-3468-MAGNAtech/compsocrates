import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_PROGRAM, PROGRAM_IDS } from "@/config/programs/types";
import { programPath, sharedProfilesPath } from "@/lib/firebase/paths";
import { identitySyncFlow, syncIdentity } from "@/lib/server/identity-sync";
import type { Actor } from "@/lib/server/membership-flows";
import { FakeFirestore } from "@/lib/server/test-support/fake-firestore";

const OTHER = PROGRAM_IDS.find((p) => p !== DEFAULT_PROGRAM)!;
const rootUser = (uid: string) => `${programPath(DEFAULT_PROGRAM, "users")}/${uid}`;
const otherUser = (uid: string) => `${programPath(OTHER, "users")}/${uid}`;
const profile = (uid: string) => `${sharedProfilesPath()}/${uid}`;

let fake: FakeFirestore;
beforeEach(() => {
  fake = new FakeFirestore();
});

describe("T-236 syncIdentity", () => {
  it("puts the root name and the sign-in email on the other program's document", async () => {
    fake.seed(rootUser("u1"), { displayName: "Alex Kim", email: "alex@example.com", teamId: "T1" });
    fake.seed(otherUser("u1"), { name: "alex kim", teamId: "F1" });
    const r = await syncIdentity(fake.asFirestore(), { uid: "u1", email: "alex@example.com" });
    expect(r.changed).toBe(true);
    expect(fake.read(otherUser("u1"))).toMatchObject({ name: "Alex Kim", email: "alex@example.com", teamId: "F1" });
    expect(fake.read(rootUser("u1"))).toMatchObject({ displayName: "Alex Kim" });
  });

  it("the shared display name wins on both documents", async () => {
    fake.seed(profile("u2"), { displayName: "Jo", teamId: "T1" });
    fake.seed(rootUser("u2"), { displayName: "Joanna" });
    fake.seed(otherUser("u2"), { name: "joanna", email: "j@example.com" });
    await syncIdentity(fake.asFirestore(), { uid: "u2", email: "j@example.com" });
    expect(fake.read(rootUser("u2"))?.displayName).toBe("Jo");
    expect(fake.read(otherUser("u2"))?.name).toBe("Jo");
  });

  it("never creates a document, and an other-program-only member keeps their name", async () => {
    fake.seed(otherUser("u3"), { name: "Sam" });
    await syncIdentity(fake.asFirestore(), { uid: "u3", email: "sam@example.com" });
    expect(fake.read(rootUser("u3"))).toBeUndefined();
    expect(fake.read(profile("u3"))).toBeUndefined();
    expect(fake.read(otherUser("u3"))).toMatchObject({ name: "Sam", email: "sam@example.com" });
  });

  it("writes nothing when everything already matches", async () => {
    fake.seed(rootUser("u4"), { displayName: "A" });
    fake.seed(otherUser("u4"), { name: "A", email: "a@example.com" });
    const r = await syncIdentity(fake.asFirestore(), { uid: "u4", email: "a@example.com" });
    expect(r).toEqual({ changed: false, fields: [] });
  });

  it("a name chosen on an Account page reaches the shared profile and both documents", async () => {
    fake.seed(profile("u5"), { displayName: "Old", teamId: "T1", bio: "kept" });
    fake.seed(rootUser("u5"), { displayName: "Old" });
    fake.seed(otherUser("u5"), { name: "New", email: "e@example.com" });
    await syncIdentity(fake.asFirestore(), { uid: "u5", newName: "New" });
    expect(fake.read(profile("u5"))).toMatchObject({ displayName: "New", bio: "kept" });
    expect(fake.read(rootUser("u5"))?.displayName).toBe("New");
    expect(fake.read(otherUser("u5"))?.name).toBe("New");
  });
});

describe("T-259 the profile picture reaches every program", () => {
  const star = { type: "preset", value: "star" };
  const bot = { type: "preset", value: "bot" };
  it("the shared profile's picture is put on both programs' user documents", async () => {
    fake.seed(profile("p1"), { displayName: "A", teamId: "T1", avatar: star });
    fake.seed(rootUser("p1"), { displayName: "A", avatar: star });
    fake.seed(otherUser("p1"), { name: "A", email: "a@example.com", avatar: bot });
    const r = await syncIdentity(fake.asFirestore(), { uid: "p1", email: "a@example.com" });
    expect(r.fields).toEqual([`${OTHER}.avatar`]);
    expect(fake.read(otherUser("p1"))?.avatar).toEqual(star);
    expect(fake.read(rootUser("p1"))?.avatar).toEqual(star);
  });
  it("a user document with no picture yet gets the profile's; no profile picture or no document writes nothing", async () => {
    fake.seed(profile("p2"), { displayName: "B", teamId: "T1", avatar: star });
    fake.seed(otherUser("p2"), { name: "B", email: "b@example.com" });
    await syncIdentity(fake.asFirestore(), { uid: "p2", email: "b@example.com" });
    expect(fake.read(otherUser("p2"))?.avatar).toEqual(star);
    expect(fake.read(rootUser("p2"))).toBeUndefined();
    fake.seed(profile("p3"), { displayName: "C", teamId: "T1" });
    fake.seed(rootUser("p3"), { displayName: "C", avatar: bot });
    fake.seed(otherUser("p3"), { name: "C", email: "c@example.com" });
    const r = await syncIdentity(fake.asFirestore(), { uid: "p3", email: "c@example.com" });
    expect(r).toEqual({ changed: false, fields: [] });
  });
});

describe("T-236 identitySyncFlow", () => {
  const actor: Actor = { uid: "u6", name: "A", email: "six@example.com", isPlatformOwner: false };

  it("syncs the caller with the token's email", async () => {
    fake.seed(otherUser("u6"), { name: "Six" });
    const r = await identitySyncFlow(fake.asFirestore(), actor, {});
    expect(r.status).toBe(200);
    expect(fake.read(otherUser("u6"))?.email).toBe("six@example.com");
  });

  it("refuses a name that is not text", async () => {
    const r = await identitySyncFlow(fake.asFirestore(), actor, { name: 5 });
    expect(r.status).toBe(400);
  });
});

describe("T-324 the preferred name reaches every program", () => {
  it("puts a saved preferred name on both documents, and an empty one removes it", async () => {
    fake.seed(rootUser("p1"), { displayName: "Alexandra Kim" });
    fake.seed(otherUser("p1"), { name: "Alexandra Kim", email: "a@example.com" });
    await syncIdentity(fake.asFirestore(), { uid: "p1", preferredName: "  Alex " });
    expect(fake.read(rootUser("p1"))?.preferredName).toBe("Alex");
    expect(fake.read(otherUser("p1"))?.preferredName).toBe("Alex");
    expect(fake.read(rootUser("p1"))?.displayName).toBe("Alexandra Kim");
    await syncIdentity(fake.asFirestore(), { uid: "p1", preferredName: "" });
    expect(fake.read(rootUser("p1"))).not.toHaveProperty("preferredName");
    expect(fake.read(otherUser("p1"))).not.toHaveProperty("preferredName");
  });
  it("leaves the preferred name alone when none is sent, and creates no document", async () => {
    fake.seed(rootUser("p2"), { displayName: "Sam", preferredName: "Sammy" });
    const r = await syncIdentity(fake.asFirestore(), { uid: "p2" });
    expect(fake.read(rootUser("p2"))?.preferredName).toBe("Sammy");
    expect(fake.read(otherUser("p2"))).toBeFalsy();
    expect(r.fields).not.toContain(`${DEFAULT_PROGRAM}.preferredName`);
  });
  it("refuses a preferred name that is not text", async () => {
    const r = await identitySyncFlow(fake.asFirestore(), { uid: "p3", email: null } as unknown as Actor, { preferredName: 5 });
    expect(r.status).toBe(400);
  });
});
