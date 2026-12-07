import { beforeEach, describe, expect, it } from "vitest";
import { clearAllReadFailures, clearReadFailure, currentReadFailures, readFailureReporter, recordReadFailure } from "@/lib/read-failures";
import type { FirestoreFailure } from "@/lib/firestore-errors";

const failure = (context: string, path: string): FirestoreFailure => ({ context, code: "permission-denied", message: "denied", path, at: "2026-11-14T00:00:00.000Z" });

beforeEach(() => clearAllReadFailures());

describe("read failures", () => {
  it("records a failed read once per path and context, and clears it when that read answers", () => {
    recordReadFailure(failure("Couldn't load the team members", "programs/x/users"));
    recordReadFailure(failure("Couldn't load the team members", "programs/x/users"));
    recordReadFailure(failure("Couldn't load scout entries", "programs/x/scoutEntries"));
    expect(currentReadFailures()).toHaveLength(2);
    clearReadFailure("Couldn't load the team members", "programs/x/users");
    expect(currentReadFailures().map((f) => f.context)).toEqual(["Couldn't load scout entries"]);
  });

  it("readFailureReporter shows a root listener's failure and clears it on its next answer (T-176)", () => {
    const reporter = readFailureReporter("Couldn't load the pick list", "teams/ABC (pickList)");
    const err = Object.assign(new Error("Missing or insufficient permissions."), { code: "permission-denied" });
    const reported = reporter.fail(err);
    expect(reported).toMatchObject({ context: "Couldn't load the pick list", code: "permission-denied", path: "teams/ABC (pickList)" });
    expect(currentReadFailures()).toHaveLength(1);
    reporter.ok();
    expect(currentReadFailures()).toHaveLength(0);
  });
});
