import { PROGRAM_IDS, type ProgramId } from "@/config/programs/types";
import { DEFAULT_RUN_READS, MAX_SWEEP_LOOPS, isDeletedAccountId } from "@/lib/deletion/constants";
import { PERSON_DATA_REGISTRY, siteEntries, type Finder, type RegistryEntry } from "@/lib/deletion/registry";
import { programPath } from "@/lib/firebase/paths";
import { membershipKey, readMembership } from "@/lib/memberships/model";
import { BudgetExhausted, checkBudget, doneKey, emptyCounters, orderEntries, readPage, runEntry, type Ctx } from "./engine";
import { FORMER_ACCOUNTS, fail, formerAccountPath, type Result } from "./job";
import type { Data, Deps, RunBudget, StoredDoc } from "./ports";

/**
 * T-022: a new account with the SAME VERIFIED EMAIL as a deleted one asks for the kept data back, and a verified admin of one of the former account's teams
 * approves it (the leads' decision, 2026-12-08). Nothing happens on its own: the person asks (plan default (3)).
 *
 *   relinkRequests/{newUid}   (root, server only)  { opaqueId, teamKeys, name, email, status: "pending" | "denied" | "running" | "stalled", requestedAt, decidedAt,
 *                                                    decidedBy (the deciding admin's uid), and while running: step, passDone, sweepLoops, runs, lastError }
 *
 * The relink is the deletion's rewrite run the other way: the opaque id is the "uid" that is looked for and the new account's uid is what it becomes; a matched
 * pair's name becomes the new account's name. Only the finders that look a row up BY ID run (equality, array-contains and the per-team lookups of the former
 * teams); rows that carry only the name "Former member" are left as they are, because that name is shared by every deleted account. The memberships are copied
 * back to `{teamId}_{newUid}` (still past: a relink restores data, never team access). Budgeted and resumable like the deletion; a sweep (count only) checks that
 * nothing still holds the opaque id, then the kept email record and the request are deleted. A relink that the sweep keeps finding rows for stops as `stalled`.
 */
export const RELINKS = "relinkRequests";
export const relinkPath = (uid: string) => `${RELINKS}/${uid}`;

export type RelinkStatus = "pending" | "denied" | "running" | "stalled";
export type RelinkStep = "rewrite" | "memberships" | "sweep";
export type RelinkDoc = {
  opaqueId: string;
  teamKeys: string[];
  name: string;
  email: string;
  status: RelinkStatus;
  requestedAt: number;
  decidedAt: number | null;
  /** The admin who approved or denied it (registry row `relinkRequestsDecider`). */
  decidedBy: string | null;
  step: RelinkStep;
  passDone: string[];
  sweepLoops: number;
  runs: number;
  lastError: string | null;
};

const STATUSES: readonly RelinkStatus[] = ["pending", "denied", "running", "stalled"];
const STEPS: readonly RelinkStep[] = ["rewrite", "memberships", "sweep"];
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

export function parseRelink(data: Data | undefined): RelinkDoc | null {
  if (!data || !isDeletedAccountId(data.opaqueId)) return null;
  return {
    opaqueId: data.opaqueId,
    teamKeys: strList(data.teamKeys),
    name: typeof data.name === "string" && data.name.trim() !== "" ? data.name.trim() : "Member",
    email: typeof data.email === "string" ? data.email : "",
    status: STATUSES.includes(data.status as RelinkStatus) ? (data.status as RelinkStatus) : "pending",
    requestedAt: typeof data.requestedAt === "number" ? data.requestedAt : 0,
    decidedAt: typeof data.decidedAt === "number" ? data.decidedAt : null,
    decidedBy: typeof data.decidedBy === "string" && data.decidedBy !== "" ? data.decidedBy : null,
    step: STEPS.includes(data.step as RelinkStep) ? (data.step as RelinkStep) : "rewrite",
    passDone: strList(data.passDone),
    sweepLoops: typeof data.sweepLoops === "number" ? data.sweepLoops : 0,
    runs: typeof data.runs === "number" ? data.runs : 0,
    lastError: typeof data.lastError === "string" ? data.lastError : null,
  };
}

/** The kept email record of a deletion. */
export type FormerAccount = { opaqueId: string; email: string; emailVerified: boolean; programs: ProgramId[]; teamIds: Record<string, string[]>; deletedAt: number };

export function parseFormerAccount(doc: StoredDoc | null): FormerAccount | null {
  if (!doc || !isDeletedAccountId(doc.id) || typeof doc.data.email !== "string") return null;
  const teamIds: Record<string, string[]> = {};
  if (doc.data.teamIds && typeof doc.data.teamIds === "object") for (const [k, v] of Object.entries(doc.data.teamIds as Data)) teamIds[k] = strList(v);
  return {
    opaqueId: doc.id,
    email: doc.data.email,
    emailVerified: doc.data.emailVerified === true,
    programs: strList(doc.data.programs).filter((p): p is ProgramId => (PROGRAM_IDS as readonly string[]).includes(p)),
    teamIds,
    deletedAt: typeof doc.data.deletedAt === "number" ? doc.data.deletedAt : 0,
  };
}

/** The team keys (`<program>:<teamId>`) of a former account: whose admins may approve its relink. */
export const formerTeamKeys = (f: FormerAccount): string[] => Object.entries(f.teamIds).flatMap(([p, ids]) => ids.map((t) => `${p}:${t}`)).sort();

/**
 * The newest kept record for a VERIFIED email (one query). An unverified email never matches, and neither does a record whose own email was not verified when the
 * account was deleted (anyone could have typed it).
 */
export async function findFormerAccount(deps: Deps, email: string | null | undefined, emailVerified: boolean): Promise<FormerAccount | null> {
  const lower = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (!emailVerified || lower === "") return null;
  const docs = await deps.store.query({ path: FORMER_ACCOUNTS, where: [{ field: "email", op: "==", value: lower }], limit: 10 });
  const found = docs.map(parseFormerAccount).filter((f): f is FormerAccount => f !== null && f.emailVerified);
  return found.sort((a, b) => b.deletedAt - a.deletedAt)[0] ?? null;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// the relink job
// ---------------------------------------------------------------------------------------------------------------------------------------------

/** The finder kinds that look a row up by the stored id (the opaque id): the only ones a relink may follow. */
const BY_ID: ReadonlySet<Finder["kind"]> = new Set(["equals", "arrayContains", "perTeamDoc", "perTeamEquals", "teamChildren", "teamDocs", "teamScan"]);

/** A rewrite entry made safe to run backwards: id-based finders only, nothing deleted, no id renamed. Null when nothing is left to run. */
export function reversible(entry: RegistryEntry): RegistryEntry | null {
  if (entry.action !== "rewrite" || entry.customStep !== undefined || !entry.rewrite) return null;
  const finders = entry.finders.filter((f) => BY_ID.has(f.kind));
  if (finders.length === 0) return null;
  const { deleteFields: _d, deleteWhen: _w, ...spec } = entry.rewrite;
  void _d;
  void _w;
  return { ...entry, finders, rewrite: spec, renameId: undefined };
}

const relinkEntries = (program: ProgramId) => orderEntries(PERSON_DATA_REGISTRY[program].filter((e) => e.scope !== "site").map(reversible).filter((e): e is RegistryEntry => e !== null));
const relinkSiteEntries = () => orderEntries(siteEntries().map(reversible).filter((e): e is RegistryEntry => e !== null));

type RelinkRun = { deps: Deps; newUid: string; req: RelinkDoc; former: FormerAccount; ctx: Ctx };

function makeCtx(deps: Deps, newUid: string, req: RelinkDoc, former: FormerAccount, budget: RunBudget, deadlineMs: number): Ctx {
  return {
    deps, uid: req.opaqueId, opaque: newUid, mode: "apply", maxReads: budget.reads, maxWrites: budget.writes, deadlineAt: deps.now() + deadlineMs, readsUsed: 0, writesUsed: 0,
    programs: former.programs.length > 0 ? former.programs : [...PROGRAM_IDS],
    teamIds: Object.fromEntries(Object.entries(former.teamIds).map(([k, v]) => [k, new Set(v)])),
    derived: { liveMatchKeys: {}, lobbyIds: {} }, derivedDirty: false, persistDerived: async () => {},
    identity: { names: [], emails: [], emailsLower: [] }, rosterNames: new Map(), counters: emptyCounters(), found: 0, foundIn: [], pairName: req.name,
  };
}

async function save(run: RelinkRun, patch: Partial<RelinkDoc> = {}): Promise<void> {
  Object.assign(run.req, patch);
  await run.deps.store.commit([{ kind: "update", path: relinkPath(run.newUid), data: { status: run.req.status, step: run.req.step, passDone: run.req.passDone, sweepLoops: run.req.sweepLoops, runs: run.req.runs, lastError: run.req.lastError } }]);
  run.ctx.writesUsed += 1;
}

async function runEntries(run: RelinkRun): Promise<void> {
  const work: { program: ProgramId; entry: RegistryEntry }[] = [];
  for (const program of run.ctx.programs) for (const entry of relinkEntries(program)) work.push({ program, entry });
  for (const entry of relinkSiteEntries()) work.push({ program: run.ctx.programs[0], entry });
  for (const { program, entry } of work) {
    const key = `${run.ctx.mode === "count" ? "sweep:" : ""}${doneKey(entry, program)}`;
    if (run.req.passDone.includes(key)) continue;
    checkBudget(run.ctx);
    const before = run.ctx.writesUsed;
    await runEntry(run.ctx, program, entry);
    if (run.ctx.mode === "count" && run.ctx.found > 0) return;
    run.req.passDone.push(key);
    if (run.ctx.writesUsed > before) await save(run);
  }
}

/** The memberships the deletion copied to `{teamId}_{opaque}` go back to `{teamId}_{newUid}`, still past. One the new account already has for that team wins. */
async function restoreMemberships(run: RelinkRun): Promise<void> {
  const { ctx, deps, newUid, req } = run;
  for (const program of ctx.programs) {
    const key = `${program}:memberships`;
    if (req.passDone.includes(key)) continue;
    const coll = programPath(program, "memberships");
    for (;;) {
      const docs = await readPage(ctx, { path: coll, where: [{ field: "uid", op: "==", value: req.opaqueId }], limit: 100 }, true);
      if (docs.length === 0) break;
      for (const d of docs) {
        const rec = readMembership(d.data);
        const id = rec ? membershipKey(rec.teamId, newUid) : null;
        if (!rec || !id?.ok) {
          await deps.store.commit([{ kind: "update", path: d.path, data: { uid: newUid, name: req.name } }]);
          ctx.writesUsed += 1;
          continue;
        }
        const target = await deps.store.get(`${coll}/${id.id}`);
        ctx.readsUsed += 1;
        const ops = target ? [{ kind: "delete" as const, path: d.path }] : [{ kind: "set" as const, path: `${coll}/${id.id}`, data: { ...d.data, uid: newUid, name: req.name, updatedAt: deps.now() } }, { kind: "delete" as const, path: d.path }];
        if (ctx.writesUsed + ops.length > ctx.maxWrites) throw new BudgetExhausted("writes");
        await deps.store.commit(ops);
        ctx.writesUsed += ops.length;
      }
    }
    // Memberships the former account VERIFIED (as an admin) name the new account again.
    for (;;) {
      const docs = await readPage(ctx, { path: coll, where: [{ field: "verifiedBy", op: "==", value: req.opaqueId }], limit: 200 }, true);
      if (docs.length === 0) break;
      if (ctx.writesUsed + docs.length > ctx.maxWrites) throw new BudgetExhausted("writes");
      await deps.store.commit(docs.map((d) => ({ kind: "update" as const, path: d.path, data: { verifiedBy: newUid } })));
      ctx.writesUsed += docs.length;
    }
    req.passDone.push(key);
    await save(run);
  }
}

export type RelinkResult = { done: boolean; status: RelinkStatus | "finished"; step: RelinkStep; stoppedBy: "budget" | "time" | null };

/** Runs (or continues) an approved relink within the budget. Only a relink in `running` moves; `stalled` needs `resume`. */
export async function runRelink(deps: Deps, newUid: string, budget: RunBudget, opts: { resume?: boolean; deadlineMs?: number } = {}): Promise<Result> {
  const snap = await deps.store.get(relinkPath(newUid));
  const req = parseRelink(snap?.data);
  if (!req) return fail(404, "no_such_request", "That request is no longer waiting.");
  if (req.status === "stalled" && opts.resume) req.status = "running";
  if (req.status !== "running") return { status: 200, body: { ok: true, done: false, status: req.status, step: req.step, stoppedBy: null } };
  const former = parseFormerAccount(await deps.store.get(formerAccountPath(req.opaqueId)));
  if (!former) {
    // The kept record is gone (the owner removed it, or a finished run's last write was lost): nothing can be restored any more.
    await deps.store.commit([{ kind: "delete", path: relinkPath(newUid) }]);
    return fail(410, "former_account_gone", "The former account's data can no longer be restored.");
  }
  const run: RelinkRun = { deps, newUid, req, former, ctx: makeCtx(deps, newUid, req, former, budget, opts.deadlineMs ?? 12_000) };
  run.req.runs += 1;
  const body = (over: Partial<RelinkResult>): Result => ({ status: 200, body: { ok: true, done: false, status: run.req.status, step: run.req.step, stoppedBy: null, ...over } });
  try {
    for (;;) {
      checkBudget(run.ctx);
      if (run.req.step === "rewrite") {
        await runEntries(run);
        await save(run, { step: "memberships", passDone: [] });
      } else if (run.req.step === "memberships") {
        await restoreMemberships(run);
        await save(run, { step: "sweep", passDone: [] });
      } else {
        run.ctx.mode = "count";
        run.ctx.found = 0;
        run.ctx.foundIn = [];
        try {
          await runEntries(run);
          if (run.ctx.found === 0) {
            const mem = await readPage(run.ctx, { path: programPath(run.ctx.programs[0], "memberships"), where: [{ field: "uid", op: "==", value: run.req.opaqueId }], limit: 1 }, true);
            run.ctx.found += mem.length;
          }
        } finally {
          run.ctx.mode = "apply";
        }
        if (run.ctx.found > 0) {
          if (run.req.sweepLoops >= MAX_SWEEP_LOOPS) {
            await save(run, { status: "stalled", lastError: `sweep found rows in: ${[...new Set(run.ctx.foundIn)].join(", ") || "memberships"}` });
            return body({});
          }
          await save(run, { step: "rewrite", passDone: [], sweepLoops: run.req.sweepLoops + 1 });
          continue;
        }
        await deps.store.commit([{ kind: "delete", path: formerAccountPath(req.opaqueId) }, { kind: "delete", path: relinkPath(newUid) }]);
        await deps.audit("finish-relink", { uid: "system", name: "Account relink" }, { programs: run.ctx.programs, rewritten: run.ctx.counters.rewritten, sweepLoops: run.req.sweepLoops });
        return { status: 200, body: { ok: true, done: true, status: "finished", step: "sweep", stoppedBy: null } };
      }
    }
  } catch (err) {
    if (err instanceof BudgetExhausted) {
      await save(run, {}).catch(() => {});
      return body({ stoppedBy: err.which === "time" ? "time" : "budget" });
    }
    const code = (err as { code?: unknown })?.code;
    await save(run, { lastError: typeof code === "string" || typeof code === "number" ? `code ${code}` : err instanceof Error ? err.name : "error" }).catch(() => {});
    throw err;
  }
}

/** Every relink an admin approved that has not finished (the cron route continues them; stalled ones wait for an admin's Approve again). */
export async function openRelinkUids(deps: Deps): Promise<string[]> {
  const docs = await deps.store.query({ path: RELINKS, where: [{ field: "status", op: "==", value: "running" }], limit: 100 });
  return docs.map((d) => d.id);
}

export const relinkBudget = (writes: number): RunBudget => ({ writes, reads: DEFAULT_RUN_READS });
