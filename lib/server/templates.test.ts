import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeFirestore } from "@/lib/server/test-support/fake-firestore";
import { buildTemplateContent } from "@/lib/templates/build";
import { SAMPLE_FORM } from "@/lib/forms/test-fixtures";

// The Admin SDK is a fake, the mailer, the push and the rate limit are mocked: this is the handler's own rule, which program's documents a template action reads
// and writes (T-007: one implementation, the program supplies only its collections and flag names).
const mocks = vi.hoisted(() => ({ send: vi.fn(), notify: vi.fn() }));
vi.mock("@/lib/server/email", () => ({ appBaseUrl: () => "https://app.test", sendEmail: mocks.send }));
vi.mock("@/lib/server/notify-platform-owners", () => ({ notifyPlatformOwnersOfTemplate: mocks.notify }));
vi.mock("@/lib/server/rate-limit", () => ({ consumeRateLimit: async () => ({ allowed: true }) }));
vi.mock("@/lib/server/owner-admin", () => ({ isPlatformOwnerToken: (d: { platformOwner?: boolean }) => d.platformOwner === true }));

import { handleTemplateAction, TemplateRouteError } from "@/lib/server/templates";

const built = buildTemplateContent({ form: SAMPLE_FORM, name: "Our template", description: "d", tags: ["x"] });
if (!built.ok) throw new Error("fixture template must build");
const content = built.content;

let fake: FakeFirestore;
const db = () => fake.asFirestore();
const act = (uid: string, body: Record<string, unknown>, extra: Record<string, unknown> = {}) => handleTemplateAction(db(), { uid, ...extra } as never, body);
const platform = { platformOwner: true };
const failure = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (err) {
    if (err instanceof TemplateRouteError) return { status: err.status, code: err.code };
    throw err;
  }
  throw new Error("expected a TemplateRouteError");
};
const tpl = (over: Record<string, unknown> = {}) => ({ ...content, ownerTeamId: "T1", authorName: "Alpha", visibility: "private", official: false, version: 1, importCount: 0, reportCount: 0, ...over });

beforeEach(() => {
  fake = new FakeFirestore();
  mocks.send.mockReset().mockResolvedValue(undefined);
  mocks.notify.mockReset().mockResolvedValue(undefined);
  // FTC: team T1 (owner o1, admin a1, plain member m1) and team T2 (admin a2)
  fake.seed("programs/ftc/teams/T1", { number: 35794, name: "Robo", ownerUid: "o1" });
  fake.seed("programs/ftc/users/o1", { name: "Olive", email: "o1@example.org", teamId: "T1", isAdmin: true, isOwner: true });
  fake.seed("programs/ftc/users/a1", { name: "Ada", teamId: "T1", isAdmin: true });
  fake.seed("programs/ftc/users/m1", { name: "Sam", teamId: "T1", isAdmin: false });
  fake.seed("programs/ftc/users/a2", { name: "Bea", teamId: "T2", isAdmin: true });
  fake.seed("programs/ftc/formTemplates/tpl1", tpl());
  // FRC (root collections, CS field names): team F1 (owner f1, admin f2, a legacy coach f3, plain member f4)
  fake.seed("teams/F1", { teamNumber: "3468", teamName: "Magna", verifiedOwnerId: "f1" });
  fake.seed("users/f1", { displayName: "Fran", email: "f1@example.org", teamId: "F1", isTeamAdmin: true });
  fake.seed("users/f2", { displayName: "Fred", teamId: "F1", isTeamAdmin: true });
  fake.seed("users/f3", { displayName: "Coach", teamId: "F1", role: "coach" });
  fake.seed("users/f4", { displayName: "Mem", teamId: "F1" });
  fake.seed("formTemplates/tplF", tpl({ ownerTeamId: "F1", authorName: "Magna" }));
});

describe("which program a request is about", () => {
  it("an unknown program is a 400 and nothing is read; no program means the default program", async () => {
    expect(await failure(act("f2", { action: "request-publish", id: "tplF", program: "nope" }))).toEqual({ status: 400, code: "unknown-program" });
    expect(await failure(act("f2", { action: "request-publish", id: "tplF", program: 7 }))).toEqual({ status: 400, code: "unknown-program" });
    await act("f2", { action: "request-publish", id: "tplF" });
    expect(fake.read("formTemplates/tplF")?.visibility).toBe("public-pending");
  });

  it("an account of one program is not a team of the other", async () => {
    expect(await failure(act("a1", { action: "request-publish", id: "tpl1" }))).toMatchObject({ status: 403 }); // an FTC admin asking the default program: no such user there
    expect(await failure(act("f2", { action: "request-publish", id: "tplF", program: "ftc" }))).toMatchObject({ status: 403 });
  });

  it("the team named in the body must be the caller's", async () => {
    expect(await failure(act("a1", { action: "request-publish", id: "tpl1", program: "ftc", teamId: "T2" }))).toEqual({ status: 403, code: "forbidden" });
    await act("a1", { action: "request-publish", id: "tpl1", program: "ftc", teamId: "T1" });
    expect(fake.read("programs/ftc/formTemplates/tpl1")?.visibility).toBe("public-pending");
  });
});

describe("FTC: publish, review and use", () => {
  it("request-publish: an admin or the owner asks; the template, the audit entry and the notice are the program's own; nothing lands at the root", async () => {
    const res = await act("a1", { action: "request-publish", id: "tpl1", program: "ftc", teamId: "T1" });
    expect(res).toMatchObject({ ok: true, visibility: "public-pending" });
    expect(fake.read("programs/ftc/formTemplates/tpl1")?.visibility).toBe("public-pending");
    expect(fake.ids("programs/ftc/auditLog")).toHaveLength(1);
    expect(fake.read(`programs/ftc/auditLog/${fake.ids("programs/ftc/auditLog")[0]}`)).toMatchObject({ teamId: "T1", actorName: "Ada", action: "request-template-publish" });
    expect(fake.ids("auditLog")).toEqual([]);
    expect(mocks.notify).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ templateId: "tpl1", program: "ftc" }));
    expect(fake.read("formTemplates/tplF")?.visibility).toBe("private");
  });

  it("a plain member and another team's admin cannot publish", async () => {
    expect(await failure(act("m1", { action: "request-publish", id: "tpl1", program: "ftc" }))).toMatchObject({ status: 403, code: "forbidden" });
    expect(await failure(act("a2", { action: "request-publish", id: "tpl1", program: "ftc" }))).toMatchObject({ status: 403, code: "forbidden" });
  });

  it("only the platform owner approves; approval makes it public, logs it in the program's platform log and tells the team's owner", async () => {
    await act("a1", { action: "request-publish", id: "tpl1", program: "ftc" });
    expect(await failure(act("a1", { action: "approve", id: "tpl1", program: "ftc" }))).toMatchObject({ status: 403 });
    await act("platform", { action: "approve", id: "tpl1", program: "ftc" }, platform);
    expect(fake.read("programs/ftc/formTemplates/tpl1")).toMatchObject({ visibility: "public" });
    const log = fake.ids("programs/ftc/platformAuditLog");
    expect(log).toHaveLength(1);
    expect(fake.read(`programs/ftc/platformAuditLog/${log[0]}`)).toMatchObject({ action: "approve-template" });
    expect(fake.ids("platformAuditLog")).toEqual([]);
    expect(mocks.send).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(mocks.send.mock.calls[0][0])).toContain("o1@example.org");
    expect(JSON.stringify(mocks.send.mock.calls[0][0])).toContain("https://app.test/ftc/admin");
  });

  it("reject returns it to its team with the reason", async () => {
    await act("a1", { action: "request-publish", id: "tpl1", program: "ftc" });
    await act("platform", { action: "reject", id: "tpl1", program: "ftc", reason: "Needs a clearer name" }, platform);
    expect(fake.read("programs/ftc/formTemplates/tpl1")).toMatchObject({ visibility: "rejected", rejectionReason: "Needs a clearer name" });
  });

  it("another team's admin imports a PUBLIC template and the use is counted once per team; a private one of another team is refused", async () => {
    fake.seed("programs/ftc/formTemplates/pub", tpl({ visibility: "public", official: true }));
    const first = await act("a2", { action: "import", id: "pub", program: "ftc", teamId: "T2" });
    expect(first).toMatchObject({ ok: true, template: { id: "pub", name: "Our template" } });
    await act("a2", { action: "import", id: "pub", program: "ftc", teamId: "T2" });
    expect(fake.read("programs/ftc/formTemplates/pub")?.importCount).toBe(1);
    expect(fake.read("programs/ftc/formTemplates/pub/imports/T2")).toMatchObject({ teamId: "T2" });
    expect(await failure(act("a2", { action: "import", id: "tpl1", program: "ftc", teamId: "T2" }))).toMatchObject({ status: 403 });
    // the team's own private template is returned without counting a use
    await act("a1", { action: "import", id: "tpl1", program: "ftc", teamId: "T1" });
    expect(fake.read("programs/ftc/formTemplates/tpl1")?.importCount).toBe(0);
    expect(fake.ids("formTemplates")).toEqual(["tplF"]);
  });

  it("a team reports another team's public template once; its own cannot be reported", async () => {
    fake.seed("programs/ftc/formTemplates/pub", tpl({ visibility: "public" }));
    await act("a2", { action: "report", id: "pub", program: "ftc", reason: "Not accurate" });
    expect(fake.read("programs/ftc/formTemplates/pub")?.reportCount).toBe(1);
    expect(await failure(act("a2", { action: "report", id: "pub", program: "ftc", reason: "Again" }))).toMatchObject({ status: 409, code: "already-reported" });
    expect(await failure(act("a1", { action: "report", id: "pub", program: "ftc", reason: "Mine" }))).toMatchObject({ status: 400, code: "own-template" });
  });

  it("a damaged template (its checksum no longer matches) cannot be published or imported", async () => {
    fake.seed("programs/ftc/formTemplates/bad", tpl({ checksum: "0".repeat(16) }));
    expect(await failure(act("a1", { action: "request-publish", id: "bad", program: "ftc" }))).toMatchObject({ status: 400, code: "damaged" });
    expect(await failure(act("a1", { action: "import", id: "bad", program: "ftc" }))).toMatchObject({ status: 500, code: "damaged" });
  });

  it("the legacy admin role is not a thing in this program: a plain member with role coach is not a manager", async () => {
    fake.seed("programs/ftc/users/c1", { name: "Coach", teamId: "T1", role: "coach" });
    expect(await failure(act("c1", { action: "request-publish", id: "tpl1", program: "ftc" }))).toMatchObject({ status: 403 });
  });
});

describe("FRC is unchanged", () => {
  it("request-publish and approve use the root collections, the root logs and the CS flags (isTeamAdmin, legacy coach)", async () => {
    for (const uid of ["f1", "f2", "f3"]) {
      fake.seed("formTemplates/tplF", tpl({ ownerTeamId: "F1" }));
      await act(uid, { action: "request-publish", id: "tplF" });
      expect(fake.read("formTemplates/tplF")?.visibility, uid).toBe("public-pending");
    }
    expect(await failure(act("f4", { action: "request-publish", id: "tplF" }))).toMatchObject({ status: 403 });
    await act("platform", { action: "approve", id: "tplF" }, platform);
    expect(fake.read("formTemplates/tplF")?.visibility).toBe("public");
    expect(fake.ids("auditLog").length).toBeGreaterThan(0);
    expect(fake.ids("platformAuditLog")).toHaveLength(1);
    expect(fake.ids("programs/ftc/auditLog")).toEqual([]);
    expect(JSON.stringify(mocks.send.mock.calls[0][0])).toContain("f1@example.org");
    expect(JSON.stringify(mocks.send.mock.calls[0][0])).toContain("https://app.test/frc/admin");
  });
});

describe("seed-official", () => {
  it("each program seeds its own games only: FTC gets its match scout form and the blank starter, FRC gets its games, the six non-match forms and the blank starter", async () => {
    const ftc = (await act("platform", { action: "seed-official", program: "ftc" }, platform)) as { results: { id: string; result: string }[] };
    expect(ftc.results.map((r) => r.id).sort()).toEqual(["official-biobuzz", "official-blank", "official-lead-scout", "official-match-strategy", "official-drive-reflection", "official-pit-scout", "official-team-strategy", "official-helper"].sort());
    expect(fake.ids("programs/ftc/formTemplates").sort()).toEqual(["official-biobuzz", "official-blank", "official-lead-scout", "official-match-strategy", "official-drive-reflection", "official-pit-scout", "official-team-strategy", "official-helper", "tpl1"].sort());
    expect(fake.read("programs/ftc/formTemplates/official-biobuzz")).toMatchObject({ visibility: "public", official: true, version: 1 });
    expect(fake.ids("formTemplates")).toEqual(["tplF"]); // nothing at the root

    const frc = (await act("platform", { action: "seed-official" }, platform)) as { results: { id: string }[] };
    expect(frc.results.map((r) => r.id)).toContain("official-rebuilt");
    expect(frc.results.map((r) => r.id)).not.toContain("official-biobuzz");
    expect(fake.ids("programs/ftc/formTemplates").some((id) => id === "official-rebuilt")).toBe(false);
    // seeding again changes nothing
    const again = (await act("platform", { action: "seed-official", program: "ftc" }, platform)) as { results: { result: string }[] };
    expect(again.results.every((r) => r.result === "unchanged")).toBe(true);
  });

  it("only a platform owner seeds", async () => {
    expect(await failure(act("a1", { action: "seed-official", program: "ftc" }))).toMatchObject({ status: 403 });
  });
});
