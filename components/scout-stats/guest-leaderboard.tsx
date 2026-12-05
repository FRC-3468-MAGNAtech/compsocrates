import { GlassPanel } from "@/components/ui/glass-panel";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { GuestRow } from "@/lib/scout-stats/guests";

/** T-048: the guests' table. One row per typed name, best accuracy first. Plain props (the page reads the data), so it renders in a test. */
export function GuestLeaderboard({ rows }: { rows: GuestRow[] }) {
  if (rows.length === 0) {
    return (
      <GlassPanel data-testid="guest-empty" className="py-8 text-center text-sm text-[var(--muted-foreground)]">
        No guest practice sessions yet for this mode and game.
      </GlassPanel>
    );
  }
  return (
    <GlassPanel>
      <Table data-testid="guest-leaderboard">
        <THead>
          <TR>
            <TH>#</TH>
            <TH>Name</TH>
            <TH className="text-right">Sessions</TH>
            <TH className="text-right">Accuracy</TH>
          </TR>
        </THead>
        <TBody>
          {rows.map((r, i) => (
            <TR key={r.key} data-testid={`guest-row-${r.key}`}>
              <TD className="tabular-nums">{i + 1}</TD>
              <TD>{r.name}</TD>
              <TD className="text-right tabular-nums">{r.sessions}</TD>
              <TD className="text-right tabular-nums">{r.accuracy === null ? "No score yet" : `${r.accuracy.toFixed(1)}%`}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </GlassPanel>
  );
}
