"use client";

import { useEffect } from "react";
import { ProgramAuth } from "@/components/program/program-auth";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { ProgramId } from "@/config/programs/types";
import { useAuth } from "@/lib/auth";
import { useAchievementPart, type AchievementPartState } from "@/lib/achievements/use-achievements";
import { ProgramScope } from "@/lib/program/context";

// T-380: the combined Achievements page. Another program's achievements are read inside that program's own scope (its data, its profile and team, its
// team's settings), exactly as its own page would, and handed up. Mounted only once the person picks that program or All, so nothing is read before.

const ALL = "all";

/** All, then one button per program. `null` is All. */
export function ProgramAchievementsFilter({ programs, value, onChange, label }: { programs: readonly ProgramId[]; value: ProgramId | null; onChange: (next: ProgramId | null) => void; label: (id: ProgramId) => string }) {
  return (
    <Tabs value={value ?? ALL} onValueChange={(v) => onChange(v === ALL ? null : (programs.find((id) => id === v) ?? null))}>
      <TabsList aria-label="Show achievements of" data-testid="achievements-program-filter">
        <TabsTrigger value={ALL} className="min-h-11 px-4">
          All
        </TabsTrigger>
        {programs.map((id) => (
          <TabsTrigger key={id} value={id} className="min-h-11 px-4">
            {label(id)}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

/** Reads one other program's part of the page and reports every change of it. Renders nothing. */
export function ProgramPartLoader({ program, onChange }: { program: ProgramId; onChange: (program: ProgramId, part: AchievementPartState) => void }) {
  return (
    <ProgramScope program={program}>
      <ProgramAuth>
        <PartReporter program={program} onChange={onChange} />
      </ProgramAuth>
    </ProgramScope>
  );
}

function PartReporter({ program, onChange }: { program: ProgramId; onChange: (program: ProgramId, part: AchievementPartState) => void }) {
  const { user, profile, loading } = useAuth();
  // Wait for this program's profile: before it arrives the person would look team-less and be counted at zero.
  const part = useAchievementPart(user?.uid ?? null, profile?.teamId || null, !loading);
  useEffect(() => onChange(program, part), [program, part, onChange]);
  return null;
}
