import { Check } from "lucide-react";
import { AchievementIcon } from "@/components/achievements/achievement-icon";
import { progressText } from "@/components/achievements/achievement-card";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Progress } from "@/components/ui/progress";
import { compareSummary, type CompareRow } from "@/lib/achievements/compare";
import { cn } from "@/lib/utils";

/**
 * T-079: one person's full achievements list beside the viewer's own, as plain props. The person's side shows only earned or not (never their progress
 * numbers, as on their profile); the viewer's side is their own progress. Rows come from `compareRows`.
 */
export function AchievementsCompareView({ name, rows }: { name: string; rows: CompareRow[] }) {
  const s = compareSummary(rows);
  return (
    <div className="flex flex-col gap-5" data-testid="achievements-compare">
      <p className="text-sm text-[var(--muted-foreground)]" aria-live="polite" data-testid="compare-summary">
        {name} has earned {s.theirEarned} of {s.total}. You have earned {s.yourEarned} of {s.total}. {s.both === 1 ? "You have 1 in common." : `You have ${s.both} in common.`}
      </p>
      {rows.length === 0 ? (
        <GlassPanel data-testid="compare-empty" className="py-10 text-center text-sm text-[var(--muted-foreground)]">
          There are no achievements to show.
        </GlassPanel>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((r) => (
            <CompareCard key={r.id} name={name} row={r} />
          ))}
        </ul>
      )}
    </div>
  );
}

function CompareCard({ name, row }: { name: string; row: CompareRow }) {
  const { def } = row.theirs;
  const theirs = row.theirs.progress.earned;
  const mine = row.mine?.progress ?? null;
  return (
    <li data-testid={`compare-${def.id}`} data-theirs={theirs} data-yours={!!mine?.earned} className={cn("glass-card flex flex-col gap-3 p-4", !theirs && "border border-dashed border-[var(--glass-border)]")}>
      <div className="flex items-start gap-3">
        <span
          className={cn("flex h-11 w-11 shrink-0 items-center justify-center rounded-full", theirs ? "text-[var(--color-primary-foreground)]" : "bg-black/5 text-[var(--muted-foreground)] dark:bg-white/10")}
          style={theirs ? { background: "var(--theme-gradient)" } : undefined}
        >
          <AchievementIcon name={def.icon} className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold">{def.name}</h3>
          <p className="text-xs text-[var(--muted-foreground)]">{def.description}</p>
          {def.scope === "season" && <p className="mt-0.5 text-[11px] text-[var(--muted-foreground)]">This season only</p>}
        </div>
      </div>
      <div className="flex flex-col gap-1.5 border-t border-[var(--glass-border)] pt-2 text-xs">
        <div className="flex items-center justify-between gap-3" data-testid={`compare-${def.id}-theirs`}>
          <span className="truncate text-[var(--muted-foreground)]">{name}</span>
          {theirs ? (
            <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
              <Check className="h-3.5 w-3.5" aria-hidden /> Earned
            </span>
          ) : (
            <span className="text-[var(--muted-foreground)]">Not yet</span>
          )}
        </div>
        <div className="flex items-center justify-between gap-3" data-testid={`compare-${def.id}-yours`}>
          <span className="text-[var(--muted-foreground)]">You</span>
          {mine?.earned ? (
            <span className="inline-flex items-center gap-1 font-medium text-emerald-400">
              <Check className="h-3.5 w-3.5" aria-hidden /> Earned
            </span>
          ) : mine ? (
            <span className="text-[var(--muted-foreground)]">{progressText(row.mine!.def, mine)}</span>
          ) : (
            <span className="text-[var(--muted-foreground)]">Not available to you</span>
          )}
        </div>
        {mine && !mine.earned && <Progress value={mine.current} max={mine.target} label={`Your progress on ${def.name}`} valueText={progressText(row.mine!.def, mine)} />}
      </div>
    </li>
  );
}
