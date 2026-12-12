"use client";

import { useCallback, useEffect, useRef, useState, type TouchEvent } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import Link from "@/components/program/link";
import { Button } from "@/components/ui/button";
import { formatRecapStat, type RecapPart } from "@/lib/recap/model";

type Screen = { id: string; kind: "intro" | "part" | "outro"; part?: RecapPart };

const SWIPE_PX = 48;

/**
 * The recap story: one screen per part, behind an intro and an outro. Next and Back buttons (44 px targets), the arrow keys and a swipe move through
 * it; the progress bar shows where you are. Motion is limited to a colour change, so it is already reduced-motion safe. Plain props: the connected
 * page fetches, a test or fixture can render this directly. Private by design: nothing here sends the recap anywhere.
 */
export function RecapStory({ eventName, parts, closeHref }: { eventName: string; parts: readonly RecapPart[]; closeHref: string }) {
  const screens: Screen[] = [{ id: "intro", kind: "intro" }, ...parts.map((part) => ({ id: part.id, kind: "part" as const, part })), { id: "outro", kind: "outro" }];
  const last = screens.length - 1;
  const [index, setIndex] = useState(0);
  const go = useCallback((delta: number) => setIndex((i) => Math.min(last, Math.max(0, i + delta))), [last]);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go]);

  const onTouchStart = (e: TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };
  const onTouchEnd = (e: TouchEvent) => {
    const start = touchStartX.current;
    touchStartX.current = null;
    const end = e.changedTouches[0]?.clientX;
    if (start === null || end === undefined) return;
    if (end - start <= -SWIPE_PX) go(1);
    else if (end - start >= SWIPE_PX) go(-1);
  };

  const screen = screens[index];
  return (
    <section aria-label={`${eventName} recap`} data-testid="recap-story" className="glass-card mx-auto flex min-h-[70dvh] w-full max-w-xl flex-col gap-5 p-5 sm:p-8" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
      <div className="flex items-center gap-3">
        <div role="progressbar" aria-label="Recap progress" aria-valuemin={1} aria-valuemax={screens.length} aria-valuenow={index + 1} data-testid="recap-progress" className="flex flex-1 gap-1">
          {screens.map((s, i) => (
            <span key={s.id} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= index ? "bg-[var(--color-primary)]" : "bg-[var(--glass-border)]"}`} />
          ))}
        </div>
        <Link href={closeHref} aria-label="Close recap" className="inline-flex h-11 w-11 items-center justify-center rounded-full text-[var(--muted-foreground)] hover:text-[var(--foreground)]">
          <X className="h-5 w-5" aria-hidden />
        </Link>
      </div>

      <div key={screen.id} data-testid={`recap-screen-${screen.id}`} aria-live="polite" className="flex flex-1 flex-col justify-center gap-5 text-center">
        {screen.kind === "intro" && (
          <>
            <p className="text-sm uppercase tracking-wide text-[var(--muted-foreground)]">Your event recap</p>
            <h1 className="text-3xl font-semibold tracking-tight">{eventName}</h1>
            <p className="text-sm text-[var(--muted-foreground)]">{parts.length === 1 ? "One thing to look back on." : `${parts.length} things to look back on.`}</p>
          </>
        )}
        {screen.kind === "part" && screen.part && <PartScreen part={screen.part} />}
        {screen.kind === "outro" && (
          <>
            <h2 className="text-2xl font-semibold tracking-tight">That was your event.</h2>
            <p className="text-sm text-[var(--muted-foreground)]">This recap is only yours. It stays here, under Recap, and is not shared with anyone.</p>
          </>
        )}
      </div>

      <div className="flex items-center justify-between gap-3">
        <Button variant="glass" size="lg" className="min-h-11" onClick={() => go(-1)} disabled={index === 0} data-testid="recap-back">
          <ChevronLeft className="h-4 w-4" aria-hidden /> Back
        </Button>
        {index < last ? (
          <Button variant="primary" size="lg" className="min-h-11" onClick={() => go(1)} data-testid="recap-next">
            Next <ChevronRight className="h-4 w-4" aria-hidden />
          </Button>
        ) : (
          <Link href={closeHref} className="inline-flex min-h-11 items-center rounded-full px-6 text-sm font-medium glass-pill" data-testid="recap-done">
            Done
          </Link>
        )}
      </div>
    </section>
  );
}

function PartScreen({ part }: { part: RecapPart }) {
  return (
    <>
      <p className="text-sm uppercase tracking-wide text-[var(--muted-foreground)]">{part.title}</p>
      <h2 className="text-2xl font-semibold tracking-tight">{part.headline}</h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {part.stats.map((s) => (
          <div key={s.id} data-testid={`recap-stat-${s.id}`} className="rounded-2xl border border-[var(--glass-border)] px-3 py-4">
            <dd className="text-3xl font-semibold tabular-nums">{formatRecapStat(s)}</dd>
            <dt className="mt-1 text-xs text-[var(--muted-foreground)]">{s.label}</dt>
          </div>
        ))}
      </dl>
      {part.items && part.items.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm text-[var(--muted-foreground)]">
          {part.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
    </>
  );
}
