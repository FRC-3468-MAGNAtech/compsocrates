"use client";

import { useEffect, useState } from "react";
import Link from "@/components/program/link";
import { ChevronRight } from "lucide-react";
import { useRouter, useSearchParams } from "@/lib/program/navigation";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Switch } from "@/components/ui/switch";
import { fetchTeamCreationEnabled, setTeamCreationEnabled } from "@/lib/team-enrollment";
import { adminTabFromQuery } from "@/lib/admin/tabs";
import { usePendingApplicationCount } from "@/lib/applications-client";
import { AdminsSeeProfilesSetting } from "@/components/admin/admins-see-profiles-setting";
import { AdminHeader, TAB_HINTS, TAB_LABELS, useAdminTabs } from "@/components/admin/admin-tabs-view";

/** The Admin Panel overview (T-266): one card per tab this viewer has, each opening the tab's own page (`/admin/<tab>`). */
export default function AdminPanelPage() {
  const router = useRouter();
  const { tabs, allowed, isPlatformOwner, showPlatformSettings, applicationsListed } = useAdminTabs();
  const pendingApplications = usePendingApplicationCount(isPlatformOwner && applicationsListed);
  const [teamCreationEnabled, setTeamCreationEnabledState] = useState<boolean | null>(null);
  const [togglingTeamCreation, setTogglingTeamCreation] = useState(false);
  const [teamCreationError, setTeamCreationError] = useState<string | null>(null);
  const searchParams = useSearchParams();
  // An old link such as /admin?tab=verify-admins goes to that tab's page.
  const queryTab = adminTabFromQuery(searchParams.get("tab"));
  useEffect(() => {
    if (queryTab) router.replace(`/admin/${queryTab}`);
  }, [queryTab, router]);

  useEffect(() => {
    if (!showPlatformSettings) return;
    fetchTeamCreationEnabled().then(setTeamCreationEnabledState);
  }, [showPlatformSettings]);

  const handleToggleTeamCreation = async (checked: boolean) => {
    setTeamCreationError(null);
    setTogglingTeamCreation(true);
    const previous = teamCreationEnabled;
    setTeamCreationEnabledState(checked);
    try {
      await setTeamCreationEnabled(checked);
    } catch (err) {
      setTeamCreationEnabledState(previous);
      setTeamCreationError(err instanceof Error ? err.message : "Couldn't change this.");
    } finally {
      setTogglingTeamCreation(false);
    }
  };

  // A teamless platform owner is not a team admin but sees the platform tabs (T-033: this used to render nothing for them).
  if (!allowed || queryTab) return null;

  return (
    <div className="flex flex-col gap-6">
      <AdminHeader />

      {showPlatformSettings && (
        <GlassPanel className="flex flex-col gap-4 border-amber-400/20">
          <h2 className="text-base font-semibold">Platform owner settings</h2>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium">Accept team applications</div>
              <div className="text-xs text-[var(--muted-foreground)]">
                Opens the Apply for a team form for both programs. Every new team comes from an application and you approve each one under Team Applications. Off (the default): the form says applications are closed.
              </div>
            </div>
            <Switch
              checked={teamCreationEnabled ?? false}
              onCheckedChange={handleToggleTeamCreation}
              disabled={teamCreationEnabled === null || togglingTeamCreation}
            />
          </div>
          {teamCreationError && <p className="text-sm text-red-400">{teamCreationError}</p>}
          <AdminsSeeProfilesSetting />
        </GlassPanel>
      )}

      <nav aria-label="Admin Panel pages" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="admin-overview">
        {tabs.map((t) => (
          <Link key={t} href={`/admin/${t}`} data-testid={`admin-card-${t}`} className="block rounded-[inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]">
            <GlassPanel interactive className="flex h-full min-h-11 items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 font-semibold">
                  {TAB_LABELS[t]}
                  {t === "applications" && pendingApplications > 0 && (
                    <span className="rounded-full bg-[var(--color-primary)] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--color-primary-foreground)]" aria-label={`${pendingApplications} waiting`}>
                      {pendingApplications}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--muted-foreground)]">{TAB_HINTS[t]}</p>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted-foreground)]" aria-hidden />
            </GlassPanel>
          </Link>
        ))}
      </nav>
    </div>
  );
}
