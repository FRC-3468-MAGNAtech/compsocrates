import { BadgeCheck } from "lucide-react";
import { HIGH_ACCURACY_MIN } from "@/lib/analytics/rescouts";
import { cn } from "@/lib/utils";

/** T-368: shown beside an accuracy only when it is 75% or more and the match's alliance was verified by a re-scout. */
export const showsVerifiedCheck = (accuracy: number | null, verified: boolean): boolean => verified && accuracy !== null && Math.round(accuracy) >= HIGH_ACCURACY_MIN;

export function VerifiedCheck({ accuracy, verified, className }: { accuracy: number | null; verified: boolean; className?: string }) {
  if (!showsVerifiedCheck(accuracy, verified)) return null;
  return (
    <span className={cn("inline-flex align-[-0.125em] text-emerald-300", className)} title="Verified by a re-scout" data-testid="verified-check">
      <BadgeCheck className="h-[1em] w-[1em]" aria-hidden />
      <span className="sr-only">Verified by a re-scout</span>
    </span>
  );
}
