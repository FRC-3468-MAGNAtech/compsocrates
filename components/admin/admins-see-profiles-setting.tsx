"use client";

import { useState } from "react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Switch } from "@/components/ui/switch";
import { useAdminsSeeAllProfiles } from "@/lib/profile/admins-see-all";
import { useProgram } from "@/lib/program/context";
import { setTeamAdminsSeeAllProfiles } from "@/lib/team";

/**
 * T-289: Team Settings, admins only: may this team's admins open every teammate's profile, private ones too? Default on. Stored on the team document
 * (`adminsSeeAllProfiles`); each team decides for itself (owner decision 2026-12-13; the platform owner's one switch for every team is gone).
 */
export function AdminsSeeProfilesSetting({ teamId, canEdit }: { teamId: string; canEdit: boolean }) {
  const program = useProgram();
  const stored = useAdminsSeeAllProfiles();
  const [pending, setPending] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  if (!canEdit) return null;
  // Unknown (the team document has not loaded) counts as ON, the default.
  const on = pending ?? stored !== false;

  const toggle = async (next: boolean) => {
    setError(null);
    setSaved(false);
    setBusy(true);
    setPending(next);
    try {
      await setTeamAdminsSeeAllProfiles(teamId, next, program);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change this.");
    } finally {
      setPending(null);
      setBusy(false);
    }
  };

  return (
    <GlassPanel className="flex flex-col gap-2" data-testid="admins-see-profiles-setting">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-sm font-medium">Admins can see every profile on this team</div>
          <div className="text-xs text-[var(--muted-foreground)]">
            On by default: this team&apos;s admins can open any teammate&apos;s profile, even a private one. Turn it off and admins see profiles like any member. Admins can still
            set their own profile private.
          </div>
        </div>
        <Switch checked={on} onCheckedChange={toggle} disabled={busy} aria-label="Admins can see every profile on this team" />
      </div>
      {saved && !error && (
        <p role="status" className="text-sm text-emerald-400" data-testid="admins-see-profiles-saved">
          Saved. {on ? "Admins can see every profile on this team." : "Admins now see profiles like any member."}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-400" data-testid="admins-see-profiles-error">
          {error}
        </p>
      )}
    </GlassPanel>
  );
}
