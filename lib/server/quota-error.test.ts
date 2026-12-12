import { describe, expect, it } from "vitest";
import { firestoreReason, isQuotaError } from "@/lib/server/memberships";

// T-255: the daily-quota guess and Firestore's own reason, as the platform routes use them.

const grpc = (code: number, message: string) => Object.assign(new Error(message), { code });

describe("isQuotaError", () => {
  it.each([
    [grpc(8, "8 RESOURCE_EXHAUSTED: Quota exceeded."), true],
    [Object.assign(new Error("x"), { code: "resource-exhausted" }), true],
    [new Error("8 RESOURCE_EXHAUSTED: Quota exceeded."), true],
    [grpc(8, "8 RESOURCE_EXHAUSTED: Received message larger than max (5242880 vs 4194304)"), false],
    [grpc(14, "14 UNAVAILABLE: No connection established"), false],
    [null, false],
  ])("%#", (err, expected) => expect(isQuotaError(err)).toBe(expected));
});

describe("firestoreReason", () => {
  it("drops the gRPC prefix", () => expect(firestoreReason(grpc(8, "8 RESOURCE_EXHAUSTED: Quota exceeded."))).toBe("Quota exceeded."));
  it("keeps a message without a prefix", () => expect(firestoreReason(new Error("Deadline passed"))).toBe("Deadline passed"));
  it("is capped at 200 characters", () => expect(firestoreReason(new Error("x".repeat(500)))?.length).toBe(200));
  it("is null without a message", () => {
    expect(firestoreReason(new Error(""))).toBeNull();
    expect(firestoreReason(null)).toBeNull();
    expect(firestoreReason(42)).toBeNull();
  });
});
