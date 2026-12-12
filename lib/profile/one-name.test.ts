import { describe, expect, it } from "vitest";
import { hasIdentityWrites, identityWrites, oneName, type IdentityState } from "@/lib/profile/one-name";

const state = (over: Partial<IdentityState> = {}): IdentityState => ({ sharedDisplayName: null, root: null, other: null, ...over });

describe("T-236 oneName", () => {
  it("prefers the shared profile's display name, then the default program's account name, then the other program's", () => {
    expect(oneName(state({ sharedDisplayName: "Shared", root: { displayName: "Root", name: "r" }, other: { name: "other", email: "" } }))).toBe("Shared");
    expect(oneName(state({ sharedDisplayName: "  ", root: { displayName: "Root", name: "r" }, other: { name: "other", email: "" } }))).toBe("Root");
    expect(oneName(state({ root: { displayName: "", name: "Legacy" }, other: { name: "other", email: "" } }))).toBe("Legacy");
    expect(oneName(state({ other: { name: "Only Other", email: "" } }))).toBe("Only Other");
    expect(oneName(state())).toBe("");
  });
});

describe("T-236 identityWrites", () => {
  it("gives the other program the root name and the sign-in email (the reported bug: a different capital letter, no email)", () => {
    const w = identityWrites(state({ root: { displayName: "Alex Kim", name: "" }, other: { name: "alex kim", email: "" } }), { email: "alex@example.com" });
    expect(w).toEqual({ other: { name: "Alex Kim", email: "alex@example.com" } });
  });

  it("an other-program-only member keeps their own name and only gains the email", () => {
    const w = identityWrites(state({ other: { name: "Sam", email: "" } }), { email: "sam@example.com" });
    expect(w).toEqual({ other: { email: "sam@example.com" } });
  });

  it("the shared display name wins on both programs' documents", () => {
    const w = identityWrites(state({ sharedDisplayName: "Jo", root: { displayName: "Joanna", name: "" }, other: { name: "joanna", email: "j@example.com" } }), { email: "j@example.com" });
    expect(w).toEqual({ root: { displayName: "Jo" }, other: { name: "Jo" } });
  });

  it("a name the person just chose becomes the one name, the shared profile included when it has a display name", () => {
    const w = identityWrites(state({ sharedDisplayName: "Old", root: { displayName: "Old", name: "" }, other: { name: "Old", email: "" } }), { newName: "  New  " });
    expect(w).toEqual({ profile: { displayName: "New" }, root: { displayName: "New" }, other: { name: "New" } });
    // An empty shared display name is left empty (the account names carry the new one).
    expect(identityWrites(state({ sharedDisplayName: "", root: { displayName: "Old", name: "" } }), { newName: "New" })).toEqual({ root: { displayName: "New" } });
  });

  it("writes nothing when everything already matches, and never for a missing document", () => {
    const same = identityWrites(state({ root: { displayName: "A", name: "" }, other: { name: "A", email: "a@example.com" } }), { email: "a@example.com" });
    expect(hasIdentityWrites(same)).toBe(false);
    expect(identityWrites(state({ root: { displayName: "A", name: "" } }), { email: "a@example.com" })).toEqual({});
  });

  it("a missing email leaves the stored one", () => {
    expect(identityWrites(state({ other: { name: "A", email: "kept@example.com" } }), { email: null })).toEqual({});
  });
});
