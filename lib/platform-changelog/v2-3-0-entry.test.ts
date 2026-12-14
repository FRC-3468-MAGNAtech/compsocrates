import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { PROGRAM_IDS } from "@/config/programs/types";
import { MAX_CHANGE_TEXT } from "@/lib/changelog";
import { parseEntryInput } from "@/lib/platform-changelog/model";
import { v230Template } from "@/lib/platform-changelog/template";
import { V2_3_0_ITEMS, v230EntryInput } from "@/lib/platform-changelog/v2-3-0-entry";

const BANNED = /rules|firestore|admin sdk|credentials|api key|token|security|vulnerab/i;

describe("the v2.3.0 entry and its editor template", () => {
  const t = v230Template("2026-12-13");

  it("is titled CompSocrates v2.3.0, tagged for both programs, and passes the server's validation", () => {
    expect(t.title).toBe("CompSocrates v2.3.0");
    expect(t.version).toBe("v2.3.0");
    expect(t.programs).toEqual([...PROGRAM_IDS]);
    expect(t).toEqual(v230EntryInput("2026-12-13"));
    const parsed = parseEntryInput(t);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value.items).toHaveLength(V2_3_0_ITEMS.length);
    for (const i of t.items) {
      expect(Object.keys(i).sort()).toEqual(["category", "programs", "text"]);
      expect(i.programs?.length ?? 0).toBeGreaterThan(0);
    }
  });

  it("has the items per section", () => {
    const count = (c: string) => V2_3_0_ITEMS.filter((i) => i.category === c).length;
    expect({ new: count("new"), improved: count("improved"), fixed: count("fixed"), removed: count("removed") }).toEqual({ new: 20, improved: 11, fixed: 9, removed: 2 });
  });

  it("is plain, short, user-facing text", () => {
    for (const i of V2_3_0_ITEMS) {
      expect(i.text.length, i.text).toBeLessThanOrEqual(MAX_CHANGE_TEXT);
      expect(i.text, i.text).toBe(i.text.trim());
      expect(i.text, i.text).not.toMatch(/[<*`]|\]\(|[\u0000-\u001F]/);
      expect(i.text, i.text).not.toMatch(BANNED);
    }
  });

  it("every proof file exists in the repository", () => {
    for (const i of V2_3_0_ITEMS) expect(existsSync(path.join(process.cwd(), i.proof!)), i.proof).toBe(true);
  });
});
