// GUARD (T-278): every write to the match library stamps `updatedAt`. The library snapshot decides whether to rebuild from a count and the NEWEST `updatedAt`
// in the collection (lib/server/snapshot-datasets.ts); a write without the stamp that does not change the count would show only at the next 6-hour boundary.
// A write call in a library writer file (one that names the collection) must carry `updatedAt` in its own arguments, or a `stamps updatedAt:` comment on the
// line above saying where the stamp comes from. Writes to other collections from those files (events, teams, the audit log) are skipped by their target.
import { describe, expect, it } from "vitest";
import { buildManualMatchDoc } from "@/lib/library/manual-match";
import { CLIENT_WRITE, writeCalls } from "@/test-stubs/stamp-guard";

const COLLECTION = "libraryMatches";
/** A file that keeps the collection name in a constant is a library writer: all its write calls are checked. */
const DEFINES = new RegExp(`=\\s*["'\`]${COLLECTION}["'\`]`);
/** Targets that are not the match library. */
const OTHER_TARGET = /\bEVENTS\b|eventRef|"teams"|AuditLog|auditRef/;
const MARKER = /stamps updatedAt:/;

function unstampedWrites(): { writers: string[]; offenders: string[] } {
  const writers = new Set<string>();
  const offenders: string[] = [];
  for (const w of writeCalls(CLIENT_WRITE, (text) => text.includes(COLLECTION))) {
    const writer = DEFINES.test(w.text);
    if (writer) writers.add(w.file);
    // Outside a writer file only a call that names the collection itself is a library write.
    if (!writer && !w.call.includes(COLLECTION)) continue;
    if (OTHER_TARGET.test(w.target)) continue;
    if (w.call.includes("updatedAt")) continue;
    if (MARKER.test(w.above)) continue;
    offenders.push(`${w.file}:${w.line} ${w.opener}`);
  }
  return { writers: [...writers], offenders };
}

describe("every match-library write stamps updatedAt (T-278)", () => {
  it("no write call to the library goes without updatedAt or a marker saying where it comes from", () => {
    const { offenders } = unstampedWrites();
    expect(offenders, "stamp updatedAt (ISO text) in the write, or explain with a `// stamps updatedAt: ...` comment on the line above").toEqual([]);
  });

  it("the guard sees the library writers (so it cannot pass by finding nothing)", () => {
    const { writers } = unstampedWrites();
    expect(writers).toEqual(expect.arrayContaining(["lib/match-library.ts", "lib/library/store.ts", "data/ftc/library.ts"]));
  });

  it("the manual-match document the store writes carries updatedAt (what its marker relies on)", () => {
    const doc = buildManualMatchDoc(
      { matchType: "Qualification", matchNumber: 1, red: { teams: [1, 2, 3], score: 10, penaltyPoints: 0 }, blue: { teams: [4, 5, 6], score: 5, penaltyPoints: 0 } } as unknown as Parameters<typeof buildManualMatchDoc>[0],
      { eventCode: "TEST", eventName: "Test", seasonId: "2026" },
      null,
      { newPublished: true, newNeedsReview: false },
      "u1",
      "2026-12-11T00:00:00.000Z"
    );
    expect(doc.updatedAt).toBe("2026-12-11T00:00:00.000Z");
  });
});
