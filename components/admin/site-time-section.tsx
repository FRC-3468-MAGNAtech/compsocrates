"use client";

import { useMemo, useState } from "react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { personName, shownName } from "@/lib/people/display-name";
import { useProgram } from "@/lib/program/context";
import { formatActiveTime, sortSiteTime, type SiteTimeRow } from "@/lib/site-time/model";
import { readTeamSiteTime, SITE_TIME_READ_LIMIT } from "@/lib/site-time/store";
import type { TeamMember } from "@/lib/team-members";

type Loaded = { rows: SiteTimeRow[]; capped: boolean };

/**
 * T-345: time on the site, per person and per day (this month and last), in Admin Panel > Audit Log. Read only when an admin asks (one read per person per
 * day), never on opening the tab.
 */
export function SiteTimeSection({ teamId, members }: { teamId: string | null; members: readonly TeamMember[] }) {
  const program = useProgram();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [person, setPerson] = useState("all");

  const rows = useMemo(() => (loaded ? sortSiteTime(person === "all" ? loaded.rows : loaded.rows.filter((r) => r.uid === person)) : []), [loaded, person]);

  async function load() {
    if (!teamId) return;
    setLoading(true);
    setFailed(false);
    try {
      setLoaded(await readTeamSiteTime(program, teamId));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <GlassPanel className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex flex-col">
          <h3 className="text-sm font-semibold">Time on site</h3>
          <p className="text-xs text-[var(--muted-foreground)]">Active time and pages opened, per person and per day, this month and last. Each device saves when it is hidden or closed, and every 30 minutes.</p>
        </div>
        <Button type="button" variant="outline" className="ml-auto" onClick={load} disabled={!teamId || loading}>
          {loading ? "Loading..." : loaded ? "Refresh" : "Show time on site"}
        </Button>
      </div>
      {failed && <p className="text-sm text-[var(--destructive)]">Couldn&apos;t load the time on site. Try again.</p>}
      {loaded && (
        <>
          <Select value={person} onValueChange={setPerson}>
            <SelectTrigger className="w-52">
              <SelectValue>{person === "all" ? "Everyone" : personName(person, members, "Member")}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Everyone</SelectItem>
              {members.map((m) => (
                <SelectItem key={m.uid} value={m.uid}>
                  {shownName(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {rows.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--muted-foreground)]">No time on site recorded for these months yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-[var(--muted-foreground)]">
                  <tr>
                    <th className="py-1 pr-3 font-medium">Day</th>
                    <th className="py-1 pr-3 font-medium">Person</th>
                    <th className="py-1 pr-3 font-medium">Active time</th>
                    <th className="py-1 font-medium">Pages</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.uid}_${r.day}`} className="border-t border-[var(--border)]">
                      <td className="py-1.5 pr-3 tabular-nums">{r.day}</td>
                      <td className="py-1.5 pr-3">{personName(r.uid, members, "Former member")}</td>
                      <td className="py-1.5 pr-3">{formatActiveTime(r.activeMs)}</td>
                      <td className="py-1.5 tabular-nums">{r.pages}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {loaded.capped && <p className="text-xs text-[var(--muted-foreground)]">Showing the first {SITE_TIME_READ_LIMIT} records.</p>}
        </>
      )}
    </GlassPanel>
  );
}
