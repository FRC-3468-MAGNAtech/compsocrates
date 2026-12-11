// Shared by the change-stamp guard tests (T-278 library, T-280 roster, T-281 flags): finds the write calls in the source tree so a guard can insist each one
// that targets its collection carries the change stamp (or a marker comment on the line above saying where the stamp comes from).
import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";

export const ROOT = join(__dirname, "..");
export const SOURCE_DIRS = ["app", "components", "lib", "data", "scripts"];

/** Browser SDK writes and batch / transaction writes (the library guard's set). */
export const CLIENT_WRITE = /\b(setDoc|updateDoc|(?:batch|first|tx|transaction)\.(?:set|update))\(/g;

export type WriteCall = {
  /** Repo-relative path, forward slashes. */
  file: string;
  line: number;
  /** The matched opener, e.g. `setDoc(`. */
  opener: string;
  /** The whole call text from `(` to its matching `)`. */
  call: string;
  /** The call's first argument (the target of a `setDoc`, or the ref of a `batch.set`). */
  target: string;
  /** The source line above the call. */
  above: string;
  /** The whole file, for guards that need more context. */
  text: string;
};

export function* sourceFiles(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "node_modules" && e.name !== ".next") yield* sourceFiles(p);
    } else if (/\.(tsx?|mjs)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) yield p;
  }
}

/** The text of the call that opens at `start` (the index of its `(`), up to the matching `)`. */
export function callText(text: string, start: number): string {
  let depth = 0;
  for (let i = start; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    else if (text[i] === ")" && --depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start);
}

/** The first argument of a call's text `(a, b)`. */
export function firstArg(call: string): string {
  let depth = 0;
  for (let i = 1; i < call.length; i += 1) {
    const c = call[i];
    if ("([{".includes(c)) depth += 1;
    else if (")]}".includes(c)) depth -= 1;
    if ((c === "," && depth === 0) || depth < 0) return call.slice(1, i);
  }
  return call;
}

/** Every write call (by `pattern`, a global regex whose match ends at the call's `(`) in the source files `keep` accepts. */
export function* writeCalls(pattern: RegExp, keep: (text: string, file: string) => boolean): Generator<WriteCall> {
  for (const dir of SOURCE_DIRS) {
    for (const path of sourceFiles(join(ROOT, dir))) {
      const file = path.slice(ROOT.length + 1).split(sep).join("/");
      const text = readFileSync(path, "utf8");
      if (!keep(text, file)) continue;
      for (const m of text.matchAll(pattern)) {
        const open = (m.index ?? 0) + m[0].length - 1;
        const call = callText(text, open);
        const lineStart = text.lastIndexOf("\n", m.index ?? 0);
        const above = text.slice(text.lastIndexOf("\n", lineStart - 1) + 1, lineStart);
        yield { file, line: text.slice(0, m.index).split("\n").length, opener: m[0], call, target: firstArg(call), above, text };
      }
    }
  }
}
