"use client";

import { useEffect, useRef } from "react";
import { storageKey } from "@/config/brand";
import { useAuth } from "@/lib/auth";
import { useProgram } from "@/lib/program/context";
import { usePathname } from "@/lib/program/navigation";
import { addActive, addPage, IDLE_MS, mergePending, parsePending, shouldFlush, TICK_MS, type FlushReason, type PendingSiteTime } from "@/lib/site-time/model";
import { saveSiteTime } from "@/lib/site-time/store";

/**
 * T-345: counts the time this tab is in active use (visible, with input in the last 5 minutes) and the pages opened, keeps the running total on the device,
 * and saves it to the person's record for the day when the tab is hidden or closed and every 30 minutes (`lib/site-time/model.ts`). Renders nothing.
 */
export function SiteTimeTracker({ teamId }: { teamId: string }) {
  const program = useProgram();
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const pathname = usePathname();
  const pendingRef = useRef<PendingSiteTime>({});
  const keyRef = useRef<string | null>(null);

  // A page opened (the first one included).
  useEffect(() => {
    if (!keyRef.current) return;
    pendingRef.current = addPage(pendingRef.current, Date.now());
    try {
      localStorage.setItem(keyRef.current, JSON.stringify(pendingRef.current));
    } catch {
      // storage full or blocked: the total stays in memory for this visit
    }
  }, [pathname]);

  useEffect(() => {
    if (!uid) return;
    const key = storageKey(`site-time:${program}:${teamId}:${uid}`);
    keyRef.current = key;
    const store = () => {
      try {
        localStorage.setItem(key, JSON.stringify(pendingRef.current));
      } catch {
        // as above
      }
    };
    try {
      pendingRef.current = mergePending(parsePending(localStorage.getItem(key)), addPage({}, Date.now()));
    } catch {
      pendingRef.current = addPage({}, Date.now());
    }
    store();

    let lastTick = Date.now();
    let lastInput = Date.now();
    let lastFlush = 0;
    const count = () => {
      const now = Date.now();
      if (document.visibilityState === "visible" && now - lastInput <= IDLE_MS) pendingRef.current = addActive(pendingRef.current, now, now - lastTick);
      lastTick = now;
      store();
    };
    const flush = (reason: FlushReason) => {
      const now = Date.now();
      if (!shouldFlush(reason, now, lastFlush, pendingRef.current)) return;
      // Taken off the device before the write: a save counts once at most (a failed one goes back).
      const sending = pendingRef.current;
      pendingRef.current = {};
      store();
      lastFlush = now;
      saveSiteTime(program, teamId, uid, sending).catch(() => {
        pendingRef.current = mergePending(pendingRef.current, sending);
        store();
      });
    };

    flush("start"); // what a closed tab left behind
    const tick = window.setInterval(() => {
      count();
      flush("interval");
    }, TICK_MS);
    const onInput = () => {
      lastInput = Date.now();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        count();
        flush("hidden");
      } else {
        lastTick = Date.now();
        lastInput = Date.now();
      }
    };
    const onPageHide = () => {
      count();
      flush("close");
    };
    const inputs = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    for (const name of inputs) window.addEventListener(name, onInput, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.clearInterval(tick);
      for (const name of inputs) window.removeEventListener(name, onInput);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      count();
      flush("close");
      keyRef.current = null;
    };
  }, [program, teamId, uid]);

  return null;
}
