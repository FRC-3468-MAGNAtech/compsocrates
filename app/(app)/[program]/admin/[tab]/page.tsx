"use client";

import { useParams } from "next/navigation";
import Link from "@/components/program/link";
import { useRouter } from "@/lib/program/navigation";
import { GlassPanel } from "@/components/ui/glass-panel";
import { usePermissions } from "@/lib/permissions";
import { adminTabFromQuery } from "@/lib/admin/tabs";
import { AdminHeader, AdminTabContent, useAdminTabs } from "@/components/admin/admin-tabs-view";

/** One Admin Panel tab on its own page (T-266): `/admin/forms`, `/admin/read-usage`, ... A tab this viewer does not have says so. */
export default function AdminTabPage() {
  const router = useRouter();
  const params = useParams<{ tab: string }>();
  const tab = adminTabFromQuery(decodeURIComponent(params.tab ?? ""));
  const { tabs, allowed, isPlatformOwner } = useAdminTabs();
  const { can } = usePermissions();

  if (!allowed) return null;

  if (!tab || !tabs.includes(tab)) {
    return (
      <div className="flex flex-col gap-6">
        <AdminHeader />
        <GlassPanel data-testid="admin-tab-missing" className="py-10 text-center">
          <h2 className="text-lg font-semibold">This Admin Panel page isn&apos;t available</h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            It may not exist in this program, or it may be for platform owners only.{" "}
            <Link href="/admin" className="underline underline-offset-2">
              Back to the Admin Panel
            </Link>
          </p>
        </GlassPanel>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <AdminHeader tab={tab} />
      <AdminTabContent tab={tab} isPlatformOwner={isPlatformOwner} canManageForms={can("manageForms")} openTab={(next) => router.push(`/admin/${next}`)} />
    </div>
  );
}
