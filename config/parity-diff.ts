/**
 * The PARITY MATRIX, the computing half (T-007 step 1): every way the two `ProgramConfig` objects differ, as a flat list of `{ key, frc, ftc }`. Pure data in, pure data
 * out: no React, no Firebase, no browser. `config/parity-matrix.ts` records WHY each difference exists; `config/parity-matrix.test.ts` fails when one has no recorded reason.
 *
 * What is compared (a difference is a key whose two values are not the same):
 *   - every scalar and list of the config, flattened to a dotted key (`event.allianceSize`, `connection.features.subIns`, `practice.noScoreIsResult`, ...);
 *   - the GROUPED parts, one key each, because they are storage layout or per-game data and differ by construction (`membership`, `deletion`, `radar`, `gameDifficulty`,
 *     `readEstimate`, `event.eventCopy`);
 *   - every page: `path:/analytics/match-prediction` is a difference when one program has the page connected and the other does not (`isPathConnected`);
 *   - every Admin Panel tab: `admin.tab:entries` is a difference when only one program lists it.
 * Not compared, because other keys cover them: `id`, `connection.paths` and `unavailablePaths` (the page keys), `admin.tabs` (the tab keys).
 */
import type { AdminTabId, ProgramConfig } from "@/config/programs/types";
import { ADMIN_TAB_IDS, isProgramId } from "@/config/programs/types";
import { isConnectedIn } from "@/config/programs";

export type Difference = { key: string; frc: string; ftc: string };

/** Config parts that differ by construction and are compared as one value each. */
const GROUPED = new Set(["membership", "deletion", "radar", "gameDifficulty", "readEstimate", "event.eventCopy", "judgeBook"]);
/** Config parts another key covers. */
const SKIPPED = new Set(["id", "connection.paths", "unavailablePaths", "admin.tabs"]);

/** A value as a comparable string: objects with their keys sorted, functions as a marker, so two equal configs always serialize alike. */
export function stable(value: unknown): string {
  return JSON.stringify(value, (_key, v) => {
    if (typeof v === "function") return "[function]";
    if (v && typeof v === "object" && !Array.isArray(v)) return Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)));
    return v;
  }) ?? "undefined";
}

const isPlain = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function flatten(value: unknown, prefix: string, out: Map<string, string>): void {
  if (prefix !== "" && SKIPPED.has(prefix)) return;
  if (prefix !== "" && (GROUPED.has(prefix) || !isPlain(value))) {
    out.set(prefix, stable(value));
    return;
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) flatten(v, prefix === "" ? k : `${prefix}.${k}`, out);
}

/** The pages to compare: every path the app has, without a program segment (`lib/nav.ts`: the sidebar pages and the Analytics tabs). */
export function programDifferences(frc: ProgramConfig, ftc: ProgramConfig, pagePaths: readonly string[]): Difference[] {
  if (!isProgramId(frc.id) || !isProgramId(ftc.id) || frc.id === ftc.id) throw new Error("programDifferences compares two different programs");
  const a = new Map<string, string>();
  const b = new Map<string, string>();
  flatten(frc, "", a);
  flatten(ftc, "", b);
  const out: Difference[] = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(key) ?? "(absent)";
    const y = b.get(key) ?? "(absent)";
    if (x !== y) out.push({ key, frc: x, ftc: y });
  }
  for (const path of pagePaths) {
    const x = isConnectedIn(frc, path);
    const y = isConnectedIn(ftc, path);
    if (x !== y) out.push({ key: `path:${path}`, frc: x ? "connected" : "not connected", ftc: y ? "connected" : "not connected" });
  }
  const tabs = (c: ProgramConfig): ReadonlySet<AdminTabId> => new Set(c.admin.tabs);
  for (const id of ADMIN_TAB_IDS) {
    const x = tabs(frc).has(id);
    const y = tabs(ftc).has(id);
    if (x !== y) out.push({ key: `admin.tab:${id}`, frc: x ? "present" : "absent", ftc: y ? "present" : "absent" });
  }
  return out;
}
