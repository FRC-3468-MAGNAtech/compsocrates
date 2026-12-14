"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Award, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { storageKey } from "@/config/brand";
import { afterSeen, earnedNoticeText, parseSeen, pendingEarned, type EarnedAchievement } from "@/lib/achievements/earned-notice";
import { springSnappy } from "@/lib/motion";
import { useRouter } from "@/lib/program/navigation";

// T-322: the popup for newly earned achievements, styled like the new-assignments popup (components/layout/team-assignments-watcher.tsx). It only looks at the
// achievements the page already computed; it reads nothing.

const seenKey = (uid: string) => `${storageKey("achievements-seen")}:${uid}`;

function readSeen(uid: string): string[] | null {
  try {
    return parseSeen(window.localStorage.getItem(seenKey(uid)));
  } catch {
    return null;
  }
}
function writeSeen(uid: string, keys: string[]) {
  try {
    window.localStorage.setItem(seenKey(uid), JSON.stringify(keys));
  } catch {
    /* private window: the popup may show again next visit */
  }
}

/** `earned` is null while the page is still computing. `onAchievementsPage` hides the "Look" button there. */
export function EarnedAchievementNotice({ uid, earned, onAchievementsPage = false }: { uid: string | null; earned: readonly EarnedAchievement[] | null; onAchievementsPage?: boolean }) {
  const router = useRouter();
  const [announce, setAnnounce] = useState<EarnedAchievement[]>([]);

  useEffect(() => {
    if (!uid || !earned) return;
    const { announce: next, baseline } = pendingEarned(earned, readSeen(uid));
    if (baseline) writeSeen(uid, baseline);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the popup follows the computed achievements and the browser's seen list
    setAnnounce(next);
  }, [uid, earned]);

  const dismiss = () => {
    if (uid) writeSeen(uid, afterSeen(readSeen(uid), announce));
    setAnnounce([]);
  };
  const text = earnedNoticeText(announce);

  return (
    <AnimatePresence>
      {text && (
        <motion.div initial={{ opacity: 0, y: -24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -24 }} transition={springSnappy} className="glass-strong fixed left-1/2 top-3 z-[var(--z-toast)] flex w-[min(92vw,420px)] -translate-x-1/2 items-center gap-3 rounded-2xl px-4 py-3 shadow-2xl" role="status" data-testid="achievement-earned-notice">
          <Award className="h-4 w-4 shrink-0 text-[var(--color-primary)]" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold">{text.title}</div>
            <div className="truncate text-xs text-[var(--muted-foreground)]">{text.detail}</div>
          </div>
          {!onAchievementsPage && (
            <Button
              size="sm"
              onClick={() => {
                dismiss();
                router.push("/achievements");
              }}
            >
              Look
            </Button>
          )}
          <button type="button" onClick={dismiss} aria-label="Dismiss" className="flex h-11 w-11 items-center justify-center rounded-lg text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
            <X className="h-4 w-4" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
