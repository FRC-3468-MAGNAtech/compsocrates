import type { AccuracyRangeRow } from "@/lib/scout-stats/adjusted-accuracy";

const pct = (v: number | null) => (v === null ? "-" : `${Math.round(v)}%`);

/** T-355: how often a scout's alliances landed in each accuracy range, against every alliance without them (Real Event details). */
export function AccuracyRanges({ rows }: { rows: AccuracyRangeRow[] }) {
  if (rows.length === 0) return null;
  return (
    <div className="mt-5 flex flex-col gap-2" data-testid="accuracy-ranges">
      <h3 className="text-sm font-semibold">Accuracy ranges</h3>
      <p className="text-xs text-[var(--muted-foreground)]">How often this scout&apos;s alliances landed in each range, against alliances without them.</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-[var(--muted-foreground)]">
            <th className="py-1 font-medium">Range</th>
            <th className="py-1 text-right font-medium">With this scout</th>
            <th className="py-1 text-right font-medium">Without</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className="border-t border-[var(--glass-border)]">
              <td className="py-1.5">{r.label}</td>
              <td className="py-1.5 text-right tabular-nums">
                {pct(r.minePercent)} <span className="text-xs text-[var(--muted-foreground)]">({r.mine})</span>
              </td>
              <td className="py-1.5 text-right tabular-nums">
                {pct(r.othersPercent)} <span className="text-xs text-[var(--muted-foreground)]">({r.others})</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
