import { describe, expect, it } from "vitest";
import { pushableRequests, subInPushMessage, subInPushPath, teammateTokens, SUB_IN_PUSH_WINDOW_MS } from "@/lib/sub-ins/push";
import type { SubInRequest } from "@/lib/sub-ins/model";

const NOW = 1_800_000_000_000;
const req = (over: Partial<SubInRequest> = {}): SubInRequest => ({
  id: "r1", teamId: "t1", eventKey: "2026arli", matchKey: "Q12", matchLabel: "Qualification 12", teamNumber: 254,
  requestedById: "ada", requestedByName: "Ada", requestedAt: NOW - 1000, status: "open",
  claimedById: null, claimedByName: null, claimedAt: null, expiresAt: NOW + 3_600_000, ...over,
});

describe("T-371 sub-in push", () => {
  it("announces only the caller's own fresh open requests on their team", () => {
    const list = [
      req(),
      req({ id: "other", requestedById: "zed" }),
      req({ id: "team", teamId: "t2" }),
      req({ id: "taken", status: "claimed" }),
      req({ id: "old", requestedAt: NOW - SUB_IN_PUSH_WINDOW_MS - 1 }),
    ];
    expect(pushableRequests(list, "ada", "t1", NOW).map((r) => r.id)).toEqual(["r1"]);
  });

  it("one match names the robot; several name the count and range", () => {
    expect(subInPushMessage([req()])).toEqual({ title: "Sub-in needed", body: "Ada needs someone to scout team 254 in Qualification 12." });
    const many = [req({ id: "b", matchLabel: "Qualification 14", requestedAt: NOW - 500 }), req()];
    expect(subInPushMessage(many)?.body).toBe("Ada needs cover for 2 matches (Qualification 12 to Qualification 14).");
    expect(subInPushMessage([])).toBeNull();
  });

  it("sends to every teammate's devices but the requester's, once each", () => {
    const members = [{ uid: "ada", fcmTokens: ["a1"] }, { uid: "zed", fcmTokens: ["z1", "z1", "z2"] }, { uid: "bo" }, { uid: "cy", fcmTokens: "bad" }];
    expect(teammateTokens(members, "ada")).toEqual(["z1", "z2"]);
  });

  it("opens the Scout page at the event", () => {
    expect(subInPushPath("2026arli")).toBe("/scout?event=2026arli&load=next");
  });
});
