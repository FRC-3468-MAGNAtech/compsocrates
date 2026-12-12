"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Shimmer } from "@/components/ui/shimmer";
import { DAILY_FREE_READS, displayKey, type DaySummary, type SnapshotRow, type Source } from "@/lib/read-meter/model";
import { useReadUsage } from "@/lib/read-meter/usage-client";

/**
 * Admin Panel > Read usage (platform owner only, the same tab in every program): documents read today and over the last 14 days, by page, by collection and the
 * ten biggest sources, against the 50,000-reads-a-day free allowance. Reading it costs at most about 15 document reads (one per day) and happens only when the
 * tab opens or on Refresh. The owner is checked on the server. A day picker shows any listed day's breakdowns (every day's document is already loaded: no reads).
 */
export function ReadUsagePanel() {
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const { state, error, loading, refresh } = useReadUsage(pickedDay);
  const today = state?.summary.today;
  const selected = state?.summary.selected;
  const isToday = !selected || selected.day === today?.day;
  const dayLabel = isToday ? "today" : `on ${selected.day}`;
  return (
    <div className="space-y-4">
      <GlassPanel className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Read usage</h2>
          <Button size="sm" variant="outline" onClick={refresh} disabled={loading}>
            {loading ? "Loading…" : "Refresh"}
          </Button>
        </div>
        <p className="flex gap-2 text-sm text-[var(--muted-foreground)]">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>
            Counts documents returned to the app by page loads and live lists (what the browsers and the listed server routes read), by Pacific-time day. It does NOT see the reads Firestore
            bills for evaluating security rules, so the Firebase console&apos;s Usage number will be higher: compare the two. Reading this tab costs about 15 reads.
          </span>
        </p>
        {error && <p className="text-sm text-red-400">{error}</p>}
        {!error && loading && !state && <Shimmer className="h-24" />}
        {state && !state.enabled && (
          <p className="rounded-xl border border-[var(--border)] p-3 text-sm">
            The meter is OFF, so nothing new is being counted. To turn it on, create the field <strong>readMeterEnabled</strong> (boolean, <strong>true</strong>) on the document{" "}
            <strong>appSettings/global</strong> in the Firestore console. Browsers pick it up within a minute or so.
          </p>
        )}
        {today && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-2xl font-semibold tabular-nums">{today.total.toLocaleString("en-US")}</span>
              <span className="text-sm text-[var(--muted-foreground)]">
                reads today ({today.day}) of {DAILY_FREE_READS.toLocaleString("en-US")} free · browsers {today.client.toLocaleString("en-US")} · server routes {today.server.toLocaleString("en-US")}
              </span>
            </div>
            <Progress value={today.total} max={DAILY_FREE_READS} label="Reads today against the free daily limit" valueText={`${today.total} of ${DAILY_FREE_READS} reads`} done={false} />
          </div>
        )}
      </GlassPanel>

      {state && (
        <>
          <GlassPanel className="space-y-2">
            <h3 className="font-semibold">Last 14 days</h3>
            <ul className="divide-y divide-[var(--border)] text-sm">
              {state.summary.days.map((d) => (
                <li key={d.day} className="flex justify-between gap-3 py-1.5 tabular-nums">
                  <span>{d.day}</span>
                  <span>{d.total.toLocaleString("en-US")}</span>
                </li>
              ))}
            </ul>
          </GlassPanel>
          <DayPicker days={state.summary.days} today={today?.day ?? ""} value={selected?.day ?? ""} onChange={(day) => setPickedDay(day === today?.day ? null : day)} />
          <div className="grid gap-4 md:grid-cols-2">
            <SourceList title={`${isToday ? "Today" : selected.day} by page`} rows={state.summary.byPage} empty={`Nothing counted ${dayLabel}.`} />
            <SourceList title={`${isToday ? "Today" : selected.day} by collection`} rows={state.summary.byCollection} empty={`Nothing counted ${dayLabel}.`} />
          </div>
          <SourceList title={`Top 10 sources ${dayLabel} (page > collection)`} rows={state.summary.top} empty={`Nothing counted ${dayLabel}.`} />
          <SnapshotRoutes rows={state.summary.snapshots} dayLabel={dayLabel} />
        </>
      )}
    </div>
  );
}

/** Which day the breakdowns describe. Only days of the last 14 with a count are offered (a day with no document has no detail); today is always offered. */
function DayPicker({ days, today, value, onChange }: { days: DaySummary[]; today: string; value: string; onChange: (day: string) => void }) {
  const options = days.filter((d) => d.day === today || d.total > 0);
  if (options.length < 2) return null;
  return (
    <GlassPanel className="flex flex-wrap items-center gap-3">
      <span className="text-sm font-medium" id="read-usage-day">
        Show the breakdown for
      </span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full sm:w-64" aria-labelledby="read-usage-day">
          <SelectValue>{value === today ? `Today (${today})` : value}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {options.map((d) => (
            <SelectItem key={d.day} value={d.day}>
              {d.day === today ? `Today (${d.day})` : d.day} · {d.total.toLocaleString("en-US")} reads
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </GlassPanel>
  );
}

function SourceList({ title, rows, empty }: { title: string; rows: Source[]; empty: string }) {
  return (
    <GlassPanel className="space-y-2">
      <h3 className="font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-[var(--muted-foreground)]">{empty}</p>
      ) : (
        <ul className="divide-y divide-[var(--border)] text-sm">
          {rows.slice(0, 15).map((r) => (
            <li key={r.source} className="flex justify-between gap-3 py-1.5">
              <span className="min-w-0 break-words">{displayKey(r.source)}</span>
              <span className="shrink-0 tabular-nums">{r.docs.toLocaleString("en-US")}</span>
            </li>
          ))}
        </ul>
      )}
    </GlassPanel>
  );
}

/**
 * Snapshot routes (read reduction 2a): how the shared server cache behaved on the chosen day. One REBUILD (or MISS) followed by hits is a shared cache; a miss on every request
 * means each server instance keeps its own copy. The documents a rebuild read are in the lists above under "server: api/snapshot/<dataset>"; a hit reads none.
 */
function SnapshotRoutes({ rows, dayLabel }: { rows: SnapshotRow[]; dayLabel: string }) {
  return (
    <GlassPanel className="space-y-2" data-testid="snapshot-routes">
      <h3 className="font-semibold">Snapshot routes {dayLabel}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-[var(--muted-foreground)]">No snapshot requests counted {dayLabel} (the routes are off, or nothing asked yet).</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm tabular-nums">
            <thead className="text-xs text-[var(--muted-foreground)]">
              <tr>
                {["Dataset", "Requests", "Hits", "Misses", "Unchanged", "Rebuilds", "Refresh throttled", "Stale", "Oversize", "Served", "Hit rate"].map((h) => (
                  <th key={h} className="py-1 pr-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {rows.map((r) => (
                <tr key={r.dataset}>
                  <td className="py-1.5 pr-3">{r.dataset}</td>
                  <td className="pr-3">{r.requests.toLocaleString("en-US")}</td>
                  <td className="pr-3">{r.hits.toLocaleString("en-US")}</td>
                  <td className="pr-3">{r.misses.toLocaleString("en-US")}</td>
                  <td className="pr-3">{r.unchanged.toLocaleString("en-US")}</td>
                  <td className="pr-3">{r.rebuilds.toLocaleString("en-US")}</td>
                  <td className="pr-3">{r.throttled.toLocaleString("en-US")}</td>
                  <td className="pr-3">{r.stale.toLocaleString("en-US")}</td>
                  <td className="pr-3">{r.oversize.toLocaleString("en-US")}</td>
                  <td className="pr-3">
                    {r.rows.toLocaleString("en-US")} rows, {formatBytes(r.bytes)}
                  </td>
                  <td>{r.hitRate === null ? "n/a" : `${Math.round(r.hitRate * 100)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </GlassPanel>
  );
}

const formatBytes = (n: number): string => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / (1024 * 1024)).toFixed(2)} MB`);
