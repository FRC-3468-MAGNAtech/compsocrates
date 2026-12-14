import type { LucideIcon } from "lucide-react";
import { BarChart3, ClipboardList, LayoutDashboard, ShieldAlert, Table2 } from "lucide-react";
import { isUnavailableInProgram } from "@/config/programs";
import type { ProgramId } from "@/config/programs/types";

// The presentation path (owner, 2026-12-14): while a tab is signed in through a demo code, the sidebar starts with these stops in order and each stop shows a
// "Next" button. Display only: every stop is a page the Demo account can already open, except the Admin Panel, which is a sample-data preview (no admin rights).

export type PresentationStop = {
  id: string;
  label: string;
  /** Program-relative. */
  href: string;
  icon: LucideIcon;
};

/** The route of the sample-data Admin Panel preview. Owned by no registered page, so the route guard lets the Demo account in; it reads nothing. */
export const ADMIN_PREVIEW_PATH = "/presentation/admin-panel";

export const PRESENTATION_STOPS: readonly PresentationStop[] = [
  { id: "dashboard", label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { id: "match-scout-form", label: "Match Scout Form", href: "/scout", icon: ClipboardList },
  { id: "match-scout-analytics", label: "Match Scout Analytics", href: "/analytics/match-scout", icon: Table2 },
  { id: "performance-reliability", label: "Performance & Reliability", href: "/analytics/performance-reliability", icon: BarChart3 },
  { id: "admin-panel-preview", label: "Admin Panel", href: ADMIN_PREVIEW_PATH, icon: ShieldAlert },
];

/** The stops this program has (a page the program lacks is left out, never shown greyed out). */
export function presentationStops(program: ProgramId): PresentationStop[] {
  return PRESENTATION_STOPS.filter((s) => !isUnavailableInProgram(program, s.href));
}

const clean = (pathname: string) => (pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname);

/** Where the current page sits on the path: its index, and the next stop (null on the last one). Null off the path. */
export function presentationPosition(stops: readonly PresentationStop[], pathname: string): { index: number; next: PresentationStop | null } | null {
  const index = stops.findIndex((s) => s.href === clean(pathname));
  if (index === -1) return null;
  return { index, next: stops[index + 1] ?? null };
}
