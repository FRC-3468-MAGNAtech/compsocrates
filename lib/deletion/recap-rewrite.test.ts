import { describe, expect, it } from "vitest";
import { PERSON_DATA_REGISTRY } from "@/lib/deletion/registry";
import { rewriteDocument } from "@/lib/deletion/rewrite";

// T-113: the team's manual recap awards name accounts by id. Deleting an account must replace its id in `awards[].people` and in `updatedBy`, and leave titles, events and other people alone.

const UID = "real-uid-123";
const OP = "deleted-0123456789abcdef0123456789abcdef";
const entries = (program: "frc" | "ftc") => PERSON_DATA_REGISTRY[program].filter((e) => e.id === "recapConfig");

describe("recapConfig registry row", () => {
  it("is listed for both programs, under the team's own settings, rewritten not deleted", () => {
    for (const program of ["frc", "ftc"] as const) {
      const rows = entries(program);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ collection: "teams/*/recapConfig", action: "rewrite", finders: [{ kind: "perTeamDoc", paths: ["recapConfig/main"] }] });
    }
  });

  it("replaces the person's id in every award's people list and in updatedBy, and nothing else", () => {
    const data = {
      version: 4,
      updatedBy: UID,
      awards: [
        { id: "a1", title: "Judges' Award", eventKey: "2026arli", judgeAwardId: "inspire", people: ["other", UID] },
        { id: "a2", title: "Banquet", eventKey: null, judgeAwardId: null, people: [UID] },
        { id: "a3", title: "Not theirs", eventKey: "2026arli", judgeAwardId: null, people: ["other"] },
      ],
      recapDates: { "2026arli": "2026-03-10" },
    };
    const patch = rewriteDocument({ id: "main", data, uid: UID, opaque: OP, spec: entries("frc")[0].rewrite! });
    expect(patch?.deleteFields).toEqual([]);
    expect(patch?.set.updatedBy).toBe(OP);
    const awards = patch?.set.awards as { id: string; title: string; people: string[] }[];
    expect(awards.map((a) => a.people)).toEqual([["other", OP], [OP], ["other"]]);
    expect(awards.map((a) => a.title)).toEqual(["Judges' Award", "Banquet", "Not theirs"]);
    expect(patch?.set.recapDates).toBeUndefined();
  });

  it("leaves a document that does not mention the person alone, and is idempotent", () => {
    const other = { version: 1, updatedBy: "someone", awards: [{ id: "a1", title: "T", people: ["other"] }] };
    expect(rewriteDocument({ id: "main", data: other, uid: UID, opaque: OP, spec: entries("ftc")[0].rewrite! })).toBeNull();
    const mine = { version: 1, updatedBy: UID, awards: [{ id: "a1", title: "T", people: [UID] }] };
    const first = rewriteDocument({ id: "main", data: mine, uid: UID, opaque: OP, spec: entries("ftc")[0].rewrite! });
    const after = { ...mine, ...(first?.set ?? {}) };
    expect(rewriteDocument({ id: "main", data: after, uid: UID, opaque: OP, spec: entries("ftc")[0].rewrite! })).toBeNull();
  });
});
