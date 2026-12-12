"use client";

import NextLink from "next/link";
import { PROGRAMS } from "@/config/programs";
import { useProgram } from "@/lib/program/context";
import { usePathname } from "@/lib/program/navigation";
import { programSwitchHref } from "@/lib/program/switch";
import { useProfilePrograms } from "@/lib/profile/use-program-buttons";
import { cn } from "@/lib/utils";

/**
 * T-050: one profile per person, with a button per program whose stats can be shown (the program the viewer came from is selected). Another
 * program's button appears only when the viewer shares a team with the person there; the button opens the same profile in that program.
 * Nothing is drawn while the reads answer or when only one program applies.
 */
export function ProfileProgramButtons({ uid, viewerUid }: { uid: string; viewerUid: string | null }) {
  const active = useProgram();
  const pathname = usePathname();
  const programs = useProfilePrograms(uid, viewerUid);
  if (!programs || programs.length < 2) return null;
  return (
    <div role="group" aria-label="Stats for program" className="glass-pill flex w-fit items-center gap-1 self-start p-1" data-testid="profile-program-buttons">
      {programs.map((id) =>
        id === active ? (
          <span
            key={id}
            aria-current="true"
            title={PROGRAMS[id].brand.fullName}
            className="flex min-h-11 items-center justify-center rounded-full px-4 text-xs font-semibold text-[var(--color-primary-foreground)]"
            style={{ background: "var(--theme-gradient)" }}
          >
            {PROGRAMS[id].brand.label}
          </span>
        ) : (
          <NextLink
            key={id}
            href={programSwitchHref(id, pathname)}
            title={PROGRAMS[id].brand.fullName}
            className={cn("flex min-h-11 items-center justify-center rounded-full px-4 text-xs font-semibold text-[var(--muted-foreground)] transition-colors hover:text-[var(--foreground)]")}
          >
            {PROGRAMS[id].brand.label}
          </NextLink>
        )
      )}
    </div>
  );
}
