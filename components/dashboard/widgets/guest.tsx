"use client";

import Link from "@/components/program/link";
import { FlaskConical } from "lucide-react";
import { Widget } from "@/components/dashboard/widget";

/** T-048: a guest account's one card. A guest is for practice scouting only, so the Dashboard says so and links straight to it (no data is read). */
export function GuestPracticeWidget() {
  return (
    <Widget title="Practice Scouting" icon={FlaskConical} size="medium" status="ready" href="/practice-scouting" linkLabel="Practice Scouting">
      <p className="text-sm text-[var(--muted-foreground)]">Scout recorded matches and see how accurate you are. Type your name when you start so your score is yours.</p>
      <Link href="/practice-scouting" className="glass-pill mt-1 inline-flex min-h-11 items-center self-start px-4 text-sm font-medium">
        Start practicing
      </Link>
    </Widget>
  );
}
