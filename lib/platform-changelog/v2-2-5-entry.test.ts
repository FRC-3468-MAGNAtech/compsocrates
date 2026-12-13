import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PROGRAM_IDS } from "@/config/programs/types";
import { MAX_CHANGE_TEXT } from "@/lib/changelog";
import { parseEntryInput } from "@/lib/platform-changelog/model";
import { v225Template } from "@/lib/platform-changelog/template";
import { V2_2_5_ITEMS, v225EntryInput } from "@/lib/platform-changelog/v2-2-5-entry";

const BANNED = /rules|firestore|admin sdk|credentials|api key|token|security|vulnerab/i;

describe("the v2.2.5 entry and its editor template", () => {
  const t = v225Template("2026-12-12");

  it("is titled CompSocrates v2.2.5, tagged for both programs (one line FTC only), and passes the server's validation", () => {
    expect(t.title).toBe("CompSocrates v2.2.5");
    expect(t.version).toBe("v2.2.5");
    expect(t.programs).toEqual([...PROGRAM_IDS]);
    expect(t).toEqual(v225EntryInput("2026-12-12"));
    const parsed = parseEntryInput(t);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value.items).toHaveLength(V2_2_5_ITEMS.length);
    for (const i of t.items) expect(Object.keys(i).sort()).toEqual(["category", "programs", "text"]);
  });

  it("has the items per section", () => {
    const count = (c: string) => V2_2_5_ITEMS.filter((i) => i.category === c).length;
    expect({ new: count("new"), improved: count("improved"), fixed: count("fixed"), removed: count("removed") }).toEqual({ new: 1, improved: 5, fixed: 1, removed: 0 });
  });

  it("is plain, short, user-facing text", () => {
    for (const i of V2_2_5_ITEMS) {
      expect(i.text.length, i.text).toBeLessThanOrEqual(MAX_CHANGE_TEXT);
      expect(i.text, i.text).toBe(i.text.trim());
      expect(i.text, i.text).not.toMatch(/[<*`]|\]\(|[\u0000-\u001F]/);
      expect(i.text, i.text).not.toMatch(BANNED);
    }
  });

  it("every proof file exists in the repository", () => {
    for (const i of V2_2_5_ITEMS) expect(existsSync(path.join(process.cwd(), i.proof!)), i.proof).toBe(true);
  });
});
