// GUARD (T-278): every write to the match library stamps `updatedAt`. The library snapshot decides whether to rebuild from a count and the NEWEST `updatedAt`
// in the collection (lib/server/snapshot-datasets.ts); a write without the stamp that does not change the count would show only at the next 6-hour boundary.
// A write call in a library writer file (one that names the collection) must carry `updatedAt` in its own arguments, or a `stamps updatedAt:` comment on the
// line above saying where the stamp comes from. Writes to other collections from those files (events, teams, the audit log) are skipped by their target.
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { buildManualMatchDoc } from "@/lib/library/manual-match";

const ROOT = join(__dirname, "..", "..");
const SOURCE_DIRS = ["app", "components", "lib", "data", "scripts"];
const COLLECTION = "libraryMatches";
/** A file that keeps the collection name in a constant is a library writer: all its write calls are checked. */
const DEFINES = new RegExp(`=\\s*["'\`]${COLLECTION}["'\`]`);
const WRITE = /\b(setDoc|updateDoc|(?:batch|first|tx|transaction)\.(?:set|update))\(/g;
/** Targets that are not the match library. */
const OTHER_TARGET = /\bEVENTS\b|eventRef|"teams"|AuditLog|auditRef/;
const MARKER = /stamps updatedAt:/;

function* sources(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules" && e.name !== ".next") yield* sources(p);
    } else if (/\.(tsx?|mjs)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) yield p;
  }
}

/** The text of the call that opens at `start` (the index of its `(`), up to the matching `)`. */
function callText(text: string, start: number): string {
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    else if (text[i] === ")" && --depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start);
}

/** The first argument of a call's text `(a, b)`. */
function firstArg(call: string): string {
  let depth = 0;
  for (let i = 1; i < call.length; i += 1) {
    const c = call[i];
    if ("([{".includes(c)) depth += 1;
    else if (")]}".includes(c)) depth -= 1;
    if ((c === "," && depth === 0) || depth < 0) return call.slice(1, i);
  }
  return call;
}

function unstampedWrites(): { writers: string[]; offenders: string[] } {
  const writers: string[] = [];
  const offenders: string[] = [];
  for (const dir of SOURCE_DIRS) {
    for (const file of sources(join(ROOT, dir))) {
      const rel = file.slice(ROOT.length + 1).split(sep).join("/");
      const text = readFileSync(file, "utf8");
      if (!text.includes(COLLECTION)) continue;
      const writer = DEFINES.test(text);
      if (writer) writers.push(rel);
      for (const m of text.matchAll(WRITE)) {
        const open = (m.index ?? 0) + m[0].length - 1;
        const call = callText(text, open);
        // Outside a writer file only a call that names the collection itself is a library write.
        if (!writer && !call.includes(COLLECTION)) continue;
        if (OTHER_TARGET.test(firstArg(call))) continue;
        if (call.includes("updatedAt")) continue;
        const lineStart = text.lastIndexOf("\n", m.index ?? 0);
        const above = text.slice(text.lastIndexOf("\n", lineStart - 1) + 1, lineStart);
        if (MARKER.test(above)) continue;
        offenders.push(`${rel}:${text.slice(0, m.index).split("\n").length} ${m[0]}`);
      }
    }
  }
  return { writers, offenders };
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
