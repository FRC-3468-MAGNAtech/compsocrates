// GUARD (T-280): every write to a user or membership document stamps `rosterChangedAt` (`lib/roster-stamp.ts`). The roster snapshot decides whether to rebuild from
// the team's counts and the NEWEST stamp (lib/server/snapshot-datasets.ts); a write without it that does not change a count would show only at the next 6-hour boundary.
// In a file that names the users or memberships collection, a write call whose target looks like a user or membership document must carry `rosterStamp` /
// `rosterChangedAt` in its own arguments, or a `stamps rosterChangedAt:` comment on the line above saying where the stamp comes from (or why none is needed: a new
// document changes the count). `.create(` calls are new documents and are skipped.
import { describe, expect, it } from "vitest";
import { isRosterDocPath, rosterStamp } from "@/lib/roster-stamp";
import { writeCalls } from "@/test-stubs/stamp-guard";

/** Browser writes, and the Admin SDK's batch / transaction / ref writes. */
const WRITE = /\b(setDoc|updateDoc|(?:batch|first|tx|txn|transaction|b)\.(?:set|update)|\w*[Rr]ef\.(?:set|update)|\.doc\([^()]*\)\.(?:set|update))\(/g;
const NAMES_COLLECTION = /["'`](users|memberships)["'`]|\bUSERS\b|\bMEMBERSHIPS\b/;
/** A target that is (or is built as) a user or membership document. */
const ROSTER_TARGET = /["'`](users|memberships)["'`]|\bUSERS\b|\bMEMBERSHIPS\b|\b(userRef|uRef|mRef|membershipRef|callerRef|targetRef|rootRef|incomingRef|oldOwnerRef|newOwner|oldOwner|outgoing|state|ref)\b|\.ref\b/;
/** `userRef.set(data)`: the target is the receiver, not the first argument. */
const RECEIVER = /(\w*[Rr]ef)\.(?:set|update)\($|\.doc\([^()]*\)\.(?:set|update)\($/;
/** Targets in those files that are not user or membership documents. */
const OTHER_TARGET = /auditLog|AuditLog|teamRef|requestRef|reqRef|appRef|markerRef|profileRef|sharedProfilesPath|TEAMS|teamJoinRequests|settingsRef|SCOUT_ENTRIES|FORM_ENTRIES|ASSIGNMENTS|EVENT_ATTENDANCE|JOIN_REQUESTS|blocksCol|reportRef|importRef|"teams"/;
/** Files that name the collections (to read them) but write only other documents through a bare `ref`. A new roster write in one of them would slip past: keep the list short. */
const SKIP_FILES = new Set([
  "lib/server/templates.ts", // form templates
  "lib/server/recap-config.ts", // the team's recap settings
  "lib/server/practice-sharing.ts", // copied practice sessions
  "app/api/applications/route.ts", // team applications
  "lib/scout-entries.ts", // scouting entries and flag states
]);
const STAMPED = /rosterStamp|rosterChangedAt|\.\.\.stamp\b/;
const MARKER = /stamps rosterChangedAt:/;

function rosterWrites(): { found: string[]; offenders: string[] } {
  const found = new Set<string>();
  const offenders: string[] = [];
  for (const w of writeCalls(WRITE, (text, file) => NAMES_COLLECTION.test(text) && file !== "lib/roster-stamp.ts" && !SKIP_FILES.has(file))) {
    const target = RECEIVER.test(w.opener) ? w.opener : w.target;
    if (OTHER_TARGET.test(target) || !ROSTER_TARGET.test(target)) continue;
    found.add(w.file);
    if (STAMPED.test(w.call) || MARKER.test(w.above)) continue;
    offenders.push(`${w.file}:${w.line} ${w.opener}${RECEIVER.test(w.opener) ? "" : target.trim().slice(0, 60)}`);
  }
  return { found: [...found], offenders };
}

describe("every user and membership write stamps rosterChangedAt (T-280)", () => {
  it("no write call to a user or membership document goes without the stamp or a marker saying where it comes from", () => {
    expect(rosterWrites().offenders, "spread rosterStamp(now) into the write, or explain with a `// stamps rosterChangedAt: ...` comment on the line above").toEqual([]);
  });

  it("the path writers (account deletion) stamp exactly the user and membership documents", () => {
    expect(isRosterDocPath("users/u1")).toBe(true);
    expect(isRosterDocPath("programs/ftc/users/u1")).toBe(true);
    expect(isRosterDocPath("programs/ftc/memberships/m1")).toBe(true);
    expect(isRosterDocPath("memberships/m1")).toBe(true);
    expect(isRosterDocPath("users")).toBe(false);
    expect(isRosterDocPath("scouting/s1")).toBe(false);
    expect(isRosterDocPath("teams/T1/settings/users")).toBe(false);
    expect(rosterStamp(5)).toEqual({ rosterChangedAt: 5 });
  });

  it("the guard sees the roster writers of both programs, browser and server (so it cannot pass by finding nothing)", () => {
    expect(rosterWrites().found).toEqual(expect.arrayContaining(["lib/auth.tsx", "lib/team-members.ts", "data/ftc/write.ts", "lib/server/membership-flows.ts", "lib/server/memberships.ts"]));
  });
});
