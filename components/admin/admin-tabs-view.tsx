"use client";

import { useEffect } from "react";
import Link from "@/components/program/link";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Badge } from "@/components/ui/badge";
import { useRouter } from "@/lib/program/navigation";
import { usePermissions } from "@/lib/permissions";
import { useAuth } from "@/lib/auth";
import { useProgramConfig } from "@/lib/program/context";
import { resolveAdminTabs } from "@/lib/admin/tabs";
import type { AdminTabId } from "@/config/programs/types";
import { useAccountDeletionEnabled } from "@/lib/deletion/client";
import { useMembershipsEnabled } from "@/lib/memberships/client";
import { MatchLibraryPanel } from "@/components/admin/match-library-panel";
import { SessionsPanel } from "@/components/admin/sessions-panel";
import { EntriesPanel } from "@/components/admin/entries-panel";
import { RescorePanel } from "@/components/admin/rescore-panel";
import { MatchScoutIdsPanel } from "@/components/admin/match-scout-ids-panel";
import { PracticeSessionIdsPanel } from "@/components/admin/practice-session-ids-panel";
import { AuditLogPanel } from "@/components/admin/audit-log-panel";
import { BackupsPanel } from "@/components/admin/backups-panel";
import { ApplicationsPanel } from "@/components/admin/applications-panel";
import { RecoveryPanel } from "@/components/admin/recovery-panel";
import { SetupCheckPanel } from "@/components/admin/setup-check-panel";
import { FormsPanel } from "@/components/forms/forms-panel";
import { PageAccessPanel } from "@/components/page-access/page-access-panel";
import { SubmissionControlsPanel } from "@/components/admin/submission-controls-panel";
import { ReviewPanelHost } from "@/components/templates/review-panel";
import { SidebarPanel } from "@/components/admin/sidebar-panel";
import { AchievementsPanel } from "@/components/admin/achievements-panel";
import { RecapAwardsHost } from "@/components/recap/recap-awards-host";
import { PlatformChangelogPanel } from "@/components/admin/platform-changelog-panel";
import { PlatformCreditsPanel } from "@/components/admin/platform-credits-panel";
import { ReadUsagePanel } from "@/components/admin/read-usage-panel";
import { HeavyReadGate } from "@/components/admin/heavy-read-gate";
import { VerifyAdminsPanel } from "@/components/admin/verify-admins-panel";
import { AccountDeletionsPanel } from "@/components/admin/account-deletions-panel";
import { AccountRequestsPanel } from "@/components/admin/account-requests-panel";

// T-266: every Admin Panel tab is its own page (`/admin/<tab>`); `/admin` is the overview. ONE list of labels, ONE header and ONE panel switch for both.

export const TAB_LABELS: Record<AdminTabId, string> = {
  "match-library": "Match Library",
  // P22: the Form Builder (owner and admin)
  forms: "Forms",
  // P26: who can open which page (admins only: this whole panel is admin-only)
  "page-access": "Page Access",
  // Session F: arrange the sidebar for the team (admins only: this whole panel is admin-only)
  sidebar: "Sidebar",
  // Session 8: rename built-in achievements, make the team's own (admins only: this whole panel is admin-only)
  achievements: "Achievements",
  // T-204: the team's awards and recap dates (also on /judge-book/awards, where a Judge Book editor who is not an admin edits them)
  recap: "Recap",
  // Session E: close new submissions for every form, or for one season's forms (team admins and owners)
  submissions: "Form Submissions",
  // Session E: every entry of every form, with Edit
  entries: "Entries",
  sessions: "Sessions",
  // CS's two admin ID utilities (/admin/match-scout-ids, /admin/practice-session-ids), pages again since T-266
  "match-scout-ids": "Match Scout IDs",
  "practice-session-ids": "Practice Session IDs",
  rescore: "Rescore",
  "audit-log": "Audit Log",
  backups: "Backups",
  // T-025: members' account deletion requests (approve or deny) and deleting a member (verified team admins; shown only while the deletion switch is ON)
  "account-requests": "Account requests",
  // P20: platform owners only
  applications: "Team Applications",
  templates: "Template Review",
  recovery: "Recovery",
  // Session 7: the ONE changelog and the ONE set of credits for the whole site; the same two tabs in every program
  "platform-changelog": "Changelog",
  "platform-credits": "Credits",
  // Memberships build 2: the platform owner verifies a team's existing admins (shown only while the memberships switch is ON)
  "verify-admins": "Verify admins",
  // Memberships build 4: opaque ids and statuses of account deletions in progress (platform owner; shown only while the deletion switch is ON)
  "account-deletions": "Account deletions",
  // Read meter (platform owner only; the same tab in every program): documents read per page and collection, by day, against the free allowance
  "read-usage": "Read usage",
  // Which environment variables the server cannot find (names only); admin-only
  "setup-check": "Setup Check",
};

/** One line under each card on the overview. */
export const TAB_HINTS: Record<AdminTabId, string> = {
  "match-library": "Events and matches the team scouts against.",
  forms: "Build and edit the team's forms.",
  "page-access": "Who can open which page.",
  sidebar: "Arrange, rename, hide and group sidebar pages.",
  achievements: "Rename achievements and make the team's own.",
  recap: "Awards and recap dates.",
  submissions: "Close submissions for every form or one season.",
  entries: "Every entry of every form, with Edit.",
  sessions: "Practice sessions and their accuracy.",
  "match-scout-ids": "Look up Match Scout entry IDs.",
  "practice-session-ids": "Look up practice session IDs.",
  rescore: "Recalculate scores and accuracy.",
  "audit-log": "Who changed what, and when.",
  backups: "Download the team's data.",
  "account-requests": "Account deletion requests.",
  applications: "Approve or deny team applications.",
  templates: "Review shared form templates.",
  recovery: "Move a team's ownership when its owner is gone.",
  "platform-changelog": "The site's changelog.",
  "platform-credits": "The site's credits.",
  "verify-admins": "Verify a team's existing admins.",
  "account-deletions": "Account deletions in progress.",
  "read-usage": "Database reads by page and collection, by day.",
  "setup-check": "Server settings the site cannot find.",
};

/** The tabs this viewer has in this program, and whether they may be on the Admin Panel at all (else they are sent to the Dashboard). */
export function useAdminTabs() {
  const router = useRouter();
  const { isAdmin, isPlatformOwner, can } = usePermissions();
  // A platform owner with no team in this program (the personal shell, memberships ON) still opens the panel, with the platform tabs only.
  const { profile } = useAuth();
  const teamless = isPlatformOwner && !profile?.teamId;
  const { admin } = useProgramConfig();
  const membershipsEnabled = useMembershipsEnabled();
  const accountDeletionEnabled = useAccountDeletionEnabled();
  // The program's own tab list (config), then who is looking: a tab the program does not list is not rendered, not just hidden.
  const tabs = resolveAdminTabs(admin, { isPlatformOwner, canManageForms: can("manageForms"), membershipsEnabled, accountDeletionEnabled, teamless });
  const allowed = isAdmin || teamless;
  useEffect(() => {
    if (!allowed) router.replace("/dashboard");
  }, [allowed, router]);
  return { tabs, allowed, isPlatformOwner, teamless, showPlatformSettings: isPlatformOwner && admin.platformSettings, applicationsListed: admin.tabs.includes("applications") };
}

/** The red "privileged area" banner; on a tab page it names the tab and links back to the overview. */
export function AdminHeader({ tab }: { tab?: AdminTabId }) {
  return (
    <GlassPanel
      strong
      className="flex items-center gap-3 border-red-400/30"
      style={{ boxShadow: "0 0 0 1px rgba(239,68,68,0.25), 0 12px 32px -12px rgba(239,68,68,0.35)" }}
    >
      {tab ? (
        <Link href="/admin" aria-label="Back to the Admin Panel" className="flex h-11 w-11 items-center justify-center rounded-2xl bg-red-500/15" data-testid="admin-back">
          <ArrowLeft className="h-5 w-5 text-red-300" />
        </Link>
      ) : (
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-red-500/15">
          <ShieldAlert className="h-5 w-5 text-red-300" />
        </span>
      )}
      <div className="min-w-0">
        {tab ? (
          <>
            <Link href="/admin" className="text-xs text-[var(--muted-foreground)] underline-offset-2 hover:underline">
              Admin Panel
            </Link>
            <h1 className="truncate text-lg font-semibold">{TAB_LABELS[tab]}</h1>
          </>
        ) : (
          <>
            <h1 className="text-lg font-semibold">Admin Panel</h1>
            <p className="text-sm text-[var(--muted-foreground)]">Elevated controls &mdash; changes here affect the whole team.</p>
          </>
        )}
      </div>
      <Badge variant="danger" className="ml-auto shrink-0">Privileged area</Badge>
    </GlassPanel>
  );
}

/** The panel of one tab. `openTab` moves to another tab's page (the Match Library and Forms send people to Rescore). */
export function AdminTabContent({ tab, isPlatformOwner, canManageForms, openTab }: { tab: AdminTabId; isPlatformOwner: boolean; canManageForms: boolean; openTab: (tab: AdminTabId) => void }) {
  switch (tab) {
    case "match-library":
      return <MatchLibraryPanel onOpenRescore={() => openTab("rescore")} />;
    case "forms":
      return canManageForms ? <FormsPanel onOpenRescore={() => openTab("rescore")} /> : null;
    case "page-access":
      return <PageAccessPanel />;
    case "sidebar":
      return <SidebarPanel />;
    case "achievements":
      return <AchievementsPanel />;
    case "recap":
      return <RecapAwardsHost allowEdit />;
    case "submissions":
      return <SubmissionControlsPanel />;
    case "entries":
      return <EntriesPanel />;
    case "sessions":
      return (
        <HeavyReadGate tool="sessions">
          <SessionsPanel />
        </HeavyReadGate>
      );
    case "match-scout-ids":
      return <MatchScoutIdsPanel />;
    case "practice-session-ids":
      return <PracticeSessionIdsPanel />;
    case "rescore":
      return (
        <HeavyReadGate tool="rescore">
          <RescorePanel />
        </HeavyReadGate>
      );
    case "audit-log":
      return (
        <HeavyReadGate tool="audit-log">
          <AuditLogPanel />
        </HeavyReadGate>
      );
    case "backups":
      return (
        <HeavyReadGate tool="backups">
          <BackupsPanel />
        </HeavyReadGate>
      );
    case "account-requests":
      return <AccountRequestsPanel />;
    case "setup-check":
      return <SetupCheckPanel />;
  }
  if (!isPlatformOwner) return null;
  switch (tab) {
    case "applications":
      return <ApplicationsPanel />;
    case "templates":
      return <ReviewPanelHost />;
    case "recovery":
      return <RecoveryPanel />;
    case "platform-changelog":
      return <PlatformChangelogPanel />;
    case "platform-credits":
      return <PlatformCreditsPanel />;
    case "verify-admins":
      return <VerifyAdminsPanel />;
    case "account-deletions":
      return <AccountDeletionsPanel />;
    case "read-usage":
      return <ReadUsagePanel />;
  }
  return null;
}
