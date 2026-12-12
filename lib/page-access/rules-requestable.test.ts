import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PAGES } from "@/lib/page-access/pages";

// T-033: a person asks for a restricted page they cannot open; the rules accept the request only for ids in `requestablePageIds()` (root) and
// `ftc_requestablePageIds()` (FTC). A restricted page missing from a list shows the request button and then fails to send (accuracy-verification did).

const rules = readFileSync(path.resolve(__dirname, "../../firestore.rules"), "utf8");

function listIn(fn: string): string[] {
  const m = new RegExp(String.raw`function ${fn}\(\) \{\s*return \[([^\]]*)\]`).exec(rules);
  if (!m) throw new Error(`${fn} not found in firestore.rules`);
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

describe("firestore.rules requestable pages", () => {
  const restricted = PAGES.filter((p) => p.access === "restricted").map((p) => p.id).sort();

  it("the root list is exactly the restricted pages", () => {
    expect(listIn("requestablePageIds").sort()).toEqual(restricted);
  });

  it("the FTC list is exactly the restricted pages", () => {
    expect(listIn("ftc_requestablePageIds").sort()).toEqual(restricted);
  });
});
