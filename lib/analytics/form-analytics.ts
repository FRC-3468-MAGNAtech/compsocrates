import { buildGameSchema, type AnalyticsColumn, type GameSchema } from "@/lib/analytics/game-schema";
import { eventCodeIn, type EventScope } from "@/lib/analytics/filters";
import { eventCodesIncludeTest, isTestEntry } from "@/lib/events/app-testing";
import type { FormEntry, FormEntryType } from "@/lib/form-entries-model";
import { seasonFormId } from "@/lib/forms/builtin";
import type { Form } from "@/lib/forms/types";

// P30: the six Analytics pages for the new forms (Lead Scout, Pit Scout, Team Strategy, Match Strategy, Drive Reflection, Helper). One registry, so the nav, the
// route pages, Scout Status and the Team Profile all agree. The raw table is the same schema-driven table Match Scout Analytics uses; these helpers shape it. Pure.

export type FormAnalyticsSlug = "lead-scout" | "pit-scout" | "team-strategy" | "match-strategy" | "drive-reflection" | "helper";

export type FormAnalyticsPage = {
  slug: FormAnalyticsSlug;
  href: string;
  title: string;
  /** The Analytics tab. */
  navLabel: string;
  formType: FormEntryType;
  /** The built-in form of the running season: what an empty page derives its columns from, and what Import CSV writes with. */
  formId: string;
  description: string;
  /** What one row is, and what the "latest only" summary keeps one of. */
  unit: "match-alliance" | "team";
  /** The Analytics page is for forms with a match / alliance column. */
  hasMatch: boolean;
  hasAlliance: boolean;
};

type PageSeed = Omit<FormAnalyticsPage, "formId">;

const PAGE_SEEDS: readonly PageSeed[] = [
  { slug: "lead-scout", href: "/analytics/lead-scout", title: "Lead Scout Analytics", navLabel: "Lead Scout", formType: "lead-scout", description: "A lead scout's read of each alliance: notes and a 1-5 skill for the alliance and each of its robots.", unit: "match-alliance", hasMatch: true, hasAlliance: true },
  { slug: "pit-scout", href: "/analytics/pit-scout", title: "Pit Scout Analytics", navLabel: "Pit Scout", formType: "pit-scout", description: "Each team's robot as seen in the pit: weight, fuel preload, balls per second and carry, climb levels, cycle times and disposition.", unit: "team", hasMatch: false, hasAlliance: false },
  { slug: "team-strategy", href: "/analytics/team-strategy", title: "Team Strategy Analytics", navLabel: "Team Strategy", formType: "team-strategy", description: "Each team's preferred starting position, what it is best at, and whether it clears the bump and trench or shoots on the move.", unit: "team", hasMatch: false, hasAlliance: false },
  { slug: "match-strategy", href: "/analytics/match-strategy", title: "Match Strategy Analytics", navLabel: "Match Strategy", formType: "match-strategy", description: "The plan for each match: every robot's starting position, role and planned climbs.", unit: "match-alliance", hasMatch: true, hasAlliance: true },
  { slug: "drive-reflection", href: "/analytics/drive-reflection", title: "Drive Reflection Analytics", navLabel: "Drive Reflection", formType: "drive-reflection", description: "What actually happened in each match (starting position, role, climbs), against the plan.", unit: "match-alliance", hasMatch: true, hasAlliance: true },
  { slug: "helper", href: "/analytics/helper", title: "Helper Analytics", navLabel: "Helper", formType: "helper", description: "The log of helping other teams in the pit.", unit: "team", hasMatch: false, hasAlliance: false },
];

/** The six pages: each page's built-in form is the REBUILT non-match form of its type (`seasonFormId`). */
export const FORM_ANALYTICS_PAGES: readonly FormAnalyticsPage[] = PAGE_SEEDS.map((seed) => ({ ...seed, formId: seasonFormId(seed.formType) }));

export const formAnalyticsPage = (slug: string): FormAnalyticsPage | null => FORM_ANALYTICS_PAGES.find((p) => p.slug === slug) ?? null;

/** The analytics page a path belongs to (`/analytics/pit-scout` and anything below it), or null. */
export function formAnalyticsPageForPath(pathname: string): FormAnalyticsPage | null {
  return FORM_ANALYTICS_PAGES.find((p) => pathname === p.href || pathname.startsWith(`${p.href}/`)) ?? null;
}

/** True on the six pages: the filter bar drops its Practice toggle and Accuracy filter there (these entries have no practice mode and no accuracy). */
export const isFormAnalyticsRoute = (pathname: string): boolean => formAnalyticsPageForPath(pathname) !== null;

// --- which entries -------------------------------------------------------------------------------------------

/** The event codes an Event filter means: `null` = every event, the active events' codes for `active`, or the chosen ones. */
export function eventCodesForScope(scope: EventScope, activeCodes: readonly string[]): string[] | null {
  if (scope.kind === "all") return null;
  if (scope.kind === "custom") return scope.codes;
  return [...activeCodes];
}

/** The entries of one form type in the chosen events. Excluded entries stay when `includeExcluded` (the raw table shows and toggles them). */
export function selectFormEntries(entries: readonly FormEntry[], formType: FormEntryType, eventCodes: readonly string[] | null, opts: { includeExcluded?: boolean } = {}): FormEntry[] {
  const withTest = eventCodesIncludeTest(eventCodes); // T-005: App Testing entries only when App Testing is chosen as an event
  return entries.filter((e) => e.formType === formType && (eventCodes === null || eventCodeIn(eventCodes, e.eventCode)) && (withTest || !isTestEntry(e)) && (opts.includeExcluded || !e.excluded));
}

/** One row's identity for "latest entry by default": a team at an event, or a match's alliance at an event. */
export function unitKey(page: Pick<FormAnalyticsPage, "unit">, e: Pick<FormEntry, "eventCode" | "teamNumber" | "matchKey" | "alliance">): string {
  return page.unit === "team" ? `${e.eventCode}|${e.teamNumber ?? ""}` : `${e.eventCode}|${e.matchKey ?? ""}|${e.alliance ?? ""}`;
}

/** Keeps the newest entry of each unit. Order of the result: newest first. */
export function latestPerUnit(page: Pick<FormAnalyticsPage, "unit">, entries: readonly FormEntry[]): FormEntry[] {
  const best = new Map<string, FormEntry>();
  for (const e of entries) {
    const k = unitKey(page, e);
    const cur = best.get(k);
    if (!cur || e.createdAtMs > cur.createdAtMs) best.set(k, e);
  }
  return [...best.values()].sort((a, b) => b.createdAtMs - a.createdAtMs);
}

/** All the entries of one unit, newest first ("see all" under a summary row). */
export function entriesOfUnit(page: Pick<FormAnalyticsPage, "unit">, entries: readonly FormEntry[], like: Pick<FormEntry, "eventCode" | "teamNumber" | "matchKey" | "alliance">): FormEntry[] {
  const k = unitKey(page, like);
  return entries.filter((e) => unitKey(page, e) === k).sort((a, b) => b.createdAtMs - a.createdAtMs);
}

// --- the raw table's columns ---------------------------------------------------------------------------------

const EVENT_COLUMN: AnalyticsColumn = { key: "event", phase: "Information", category: "Information", label: "Event", type: "event", sortable: true, width: 200, getValue: (e) => e.eventCode };
const ALLIANCE_COLUMN: AnalyticsColumn = { key: "alliance", phase: "Information", category: "Information", label: "Alliance", type: "text", sortable: true, width: 100, getValue: (e) => (e.alliance === "red" ? "Red" : e.alliance === "blue" ? "Blue" : "") };

/**
 * The raw table for one of these forms: the schema's own columns (three-tier header), with Match and Alliance only on forms that ask for them, an Event column
 * when more than one event is shown, and Team only where the form has a team (a Lead Scout entry's teams are columns of their own). Match, Team and Scout stay sticky.
 */
export function buildFormSchema(form: Form, opts: { multiEvent: boolean; page?: Pick<FormAnalyticsPage, "hasMatch" | "hasAlliance"> }): GameSchema {
  const base = buildGameSchema(form);
  const has = (type: string) => form.sections.some((s) => s.fields.some((f) => f.type === type));
  const hasMatch = opts.page?.hasMatch ?? has("matchPicker");
  const hasAlliance = opts.page?.hasAlliance ?? has("alliancePicker");
  const hasTeam = has("teamPicker") && form.sections.some((s) => s.fields.some((f) => f.type === "teamPicker" && f.key === "teamNumber"));
  const out: AnalyticsColumn[] = [];
  for (const c of base.columns) {
    if (c.key === "match" && !hasMatch) continue;
    if (c.key === "team" && !hasTeam) continue;
    out.push(c);
    if (c.key === "match" && hasAlliance) out.push({ ...ALLIANCE_COLUMN, sticky: true, width: 90 });
  }
  if (opts.multiEvent) {
    const at = out.findIndex((c) => c.key === "scout") + 1;
    out.splice(at, 0, EVENT_COLUMN);
  }
  return { ...base, columns: out };
}
