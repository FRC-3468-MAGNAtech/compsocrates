// GUARD (T-281): every write to `scoutingFlagStates` stamps `updatedAt` (ms). The flags snapshot decides whether to rebuild from the team's count and the NEWEST
// `updatedAt` in the collection (lib/server/snapshot-datasets.ts); a write without the stamp that does not change the count would show only at the next 6-hour boundary.
// A write call whose target is the flag collection (the literal, a `FLAG_COLLECTION` constant, or a ref built from one in the same file) must carry `updatedAt` in its
// own arguments, or a `stamps updatedAt:` comment on the line above naming the builder that adds it. The two builders are checked below.
import { describe, expect, it } from "vitest";
import { formEntryToFlagStatePatch } from "@/data/cs/forms";
import { entryFlagStatePatch } from "@/data/cs/scouting";
import { CLIENT_WRITE, writeCalls } from "@/test-stubs/stamp-guard";

const COLLECTION = "scoutingFlagStates";
const MARKER = /stamps updatedAt:/;

function isFlagTarget(target: string, text: string): boolean {
  if (target.includes(COLLECTION) || target.includes("FLAG_COLLECTION")) return true;
  const ident = /^\s*(\w+)\s*$/.exec(target)?.[1];
  return ident !== undefined && new RegExp(`\\b${ident}\\s*=\\s*doc\\([^)]*(FLAG_COLLECTION|${COLLECTION})`).test(text);
}

function flagWrites(): { found: string[]; offenders: string[] } {
  const found: string[] = [];
  const offenders: string[] = [];
  for (const w of writeCalls(CLIENT_WRITE, (text) => text.includes(COLLECTION))) {
    if (!isFlagTarget(w.target, w.text)) continue;
    found.push(w.file);
    if (w.call.includes("updatedAt") || MARKER.test(w.above)) continue;
    offenders.push(`${w.file}:${w.line} ${w.opener}`);
  }
  return { found, offenders };
}

describe("every flag-state write stamps updatedAt (T-281)", () => {
  it("no write call to scoutingFlagStates goes without updatedAt or a marker saying where it comes from", () => {
    expect(flagWrites().offenders, "stamp updatedAt (ms) in the write, or explain with a `// stamps updatedAt: ...` comment on the line above").toEqual([]);
  });

  it("the guard sees both flag writers (so it cannot pass by finding nothing)", () => {
    expect(flagWrites().found).toEqual(expect.arrayContaining(["lib/scout-entries.ts", "lib/form-entries.ts"]));
  });

  it("entryFlagStatePatch stamps updatedAt (what the Scout entry write's marker relies on)", () => {
    const patch = entryFlagStatePatch(
      { id: "e1", teamId: "T1", autoFlags: [], manualFlags: [{ reason: "Other", addedAt: "2026-12-11T00:00:00.000Z" }], excludeFromAccuracy: false, submittedAt: "2026-12-11T00:00:00.000Z" } as unknown as Parameters<typeof entryFlagStatePatch>[0],
      {},
      null,
      { now: 1_800_000_000_000, teamId: "T1", actorUid: "u1" }
    );
    expect(patch?.updatedAt).toBe(1_800_000_000_000);
  });

  it("formEntryToFlagStatePatch stamps updatedAt (what the form entry write's marker relies on)", () => {
    const write = formEntryToFlagStatePatch(
      { id: "p1", teamId: "T1", formType: "pit-scout", flags: [{ id: "f", reason: "Other", addedAt: "2026-12-11T00:00:00.000Z" }], excluded: false } as unknown as Parameters<typeof formEntryToFlagStatePatch>[0],
      undefined,
      { now: 1_800_000_000_000, actorUid: "u1" }
    );
    expect(write?.data.updatedAt).toBe(1_800_000_000_000);
  });
});
