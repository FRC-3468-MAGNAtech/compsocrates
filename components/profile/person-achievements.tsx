"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft } from "lucide-react";
import Link from "@/components/program/link";
import { AchievementsError, AchievementsSkeleton } from "@/components/achievements/achievements-view";
import { AchievementsCompareView } from "@/components/achievements/compare-view";
import { GlassPanel } from "@/components/ui/glass-panel";
import { EVENT_CONFIG } from "@/config/event";
import { compareRows } from "@/lib/achievements/compare";
import { useAchievementConfig, useAchievementItems } from "@/lib/achievements/use-achievements";
import { useAuth } from "@/lib/auth";
import { currentSeasonFor } from "@/lib/events/event-status";
import { withPerson } from "@/lib/memberships/past-member";
import { useFormerMember } from "@/lib/memberships/use-former-member";
import { usePermissions } from "@/lib/permissions";
import { useAdminsSeeAllProfiles } from "@/lib/profile/admins-see-all";
import { assignedEventCodes, teamAssignedEventCodes } from "@/lib/profile/assigned-events";
import { profileAccess } from "@/lib/profile/model";
import { useProfile } from "@/lib/profile/service";
import { computeProfileStats } from "@/lib/profile/stats";
import { useRouter } from "@/lib/program/navigation";
import { useProgramConfig } from "@/lib/program/context";
import { useScoutStatsSources } from "@/lib/scout-stats/use-scout-stats";
import { useTeamAssignmentSlots } from "@/lib/scout-status/use-assignments";
import { useTeamAssignmentDocs } from "@/lib/team-assignments/store";
import { useTeamMembers, type TeamMember } from "@/lib/team-members";
import { shownName } from "@/lib/people/display-name";

/**
 * T-079: `/people/:uid/achievements`, the "View all" behind another person's profile. Their full achievements list beside the viewer's own.
 * It follows the profile's privacy decision exactly (a private profile shows only the note), shows the person's earned state and never their
 * progress numbers, and opens your own achievements page when the uid is yours.
 */
export function PersonAchievements({ uid }: { uid: string }) {
  const { user, profile: me } = useAuth();
  const router = useRouter();
  const teamId = me?.teamId ?? null;
  const isSelf = !!user && user.uid === uid;
  const { members, loaded: membersLoaded } = useTeamMembers(teamId);
  const state = useProfile(uid, teamId);
  const rosterMember = members.find((m) => m.uid === uid) ?? null;
  const former = useFormerMember(uid, teamId, membersLoaded && !rosterMember);
  const member = rosterMember ?? (former.status === "found" ? former.member : null);
  const { isPlatformOwner } = usePermissions();
  const adminsSeeAll = useAdminsSeeAllProfiles();

  useEffect(() => {
    if (isSelf) router.replace("/achievements");
  }, [isSelf, router]);

  const back = (
    <Link href={`/people/${encodeURIComponent(uid)}`} className="inline-flex items-center gap-1.5 text-sm text-[var(--muted-foreground)] hover:text-[var(--foreground)]" data-testid="compare-back">
      <ArrowLeft className="h-4 w-4" /> Back to profile
    </Link>
  );
  const note = (testId: string, title: string, text: string) => (
    <div className="flex flex-col gap-4">
      {back}
      <GlassPanel data-testid={testId} className="py-10 text-center">
        <h1 className="text-lg font-semibold">{title}</h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">{text}</p>
      </GlassPanel>
    </div>
  );

  if (isSelf) return <AchievementsSkeleton />;
  if (!membersLoaded || state.status === "loading" || former.status === "loading") return <AchievementsSkeleton />;
  if (!member) return note("compare-not-found", "We couldn't find that person", "They may not be on your team, or the link may be out of date.");
  if (state.status === "error") return <AchievementsError message="Couldn't load this profile. Check your connection and reload the page." />;

  const access = state.status === "denied"
    ? "limited"
    : profileAccess({
        viewerUid: user?.uid ?? "",
        viewerIsAdmin: !!me?.isAdmin,
        viewerIsPlatformOwner: isPlatformOwner,
        sameTeam: true,
        targetUid: member.uid,
        visibility: state.status === "ready" ? state.profile?.visibility : undefined,
        adminsSeeAll,
      });
  if (access === "limited") return note("compare-private", "This profile is private", `${shownName(member)} keeps their achievements to themselves.`);

  return <PersonAchievementsLoaded member={member} viewerUid={user?.uid ?? ""} teamId={teamId} backLink={back} />;
}

/** Only mounted when the viewer may see the profile: this is the part that loads the team's scouting data. */
function PersonAchievementsLoaded({ member, viewerUid, teamId, backLink }: { member: TeamMember; viewerUid: string; teamId: string | null; backLink: React.ReactNode }) {
  const { event: eventRules } = useProgramConfig();
  const sources = useScoutStatsSources(teamId);
  const settings = useAchievementConfig(true);
  const [nowMs] = useState(() => Date.now());
  const { slotsByEvent, loaded: slotsLoaded } = useTeamAssignmentSlots(teamId);
  const { docs: teamDocs, loaded: teamDocsLoaded } = useTeamAssignmentDocs(teamId);
  const ready = sources.loaded && slotsLoaded && teamDocsLoaded;

  const factsFor = useMemo(() => {
    if (!ready) return null;
    const eventScope = { season: currentSeasonFor(eventRules.seasonKind, nowMs, EVENT_CONFIG.season), keyShape: eventRules.keyShape };
    const stats = (person: TeamMember | null, uid: string) =>
      computeProfileStats({
        uid,
        members: person ? withPerson(sources.members, person) : sources.members,
        sessions: sources.sessions,
        entries: sources.entries,
        libraryMatchesById: sources.libraryMatchesById,
        attendance: sources.attendance,
        assignedEventCodes: assignedEventCodes({ uid, slotsByEvent, teamDocs }),
        teamAssignedEventCodes: teamAssignedEventCodes({ slotsByEvent, teamDocs }),
        now: new Date(nowMs),
        eventScope,
      }).achievementFacts;
    return { theirs: stats(member, member.uid), mine: stats(null, viewerUid) };
  }, [ready, sources.members, sources.sessions, sources.entries, sources.libraryMatchesById, sources.attendance, slotsByEvent, teamDocs, member, viewerUid, nowMs, eventRules.seasonKind, eventRules.keyShape]);

  const theirItems = useAchievementItems(factsFor?.theirs ?? null, settings.config);
  const myItems = useAchievementItems(factsFor?.mine ?? null, settings.config);
  const rows = useMemo(() => (theirItems && myItems ? compareRows(theirItems, myItems) : null), [theirItems, myItems]);

  const sourceError = sources.sourceErrors[0] ?? null;
  return (
    <div className="flex flex-col gap-5">
      {backLink}
      <h1 className="text-2xl font-semibold tracking-tight">{shownName(member)}&apos;s achievements</h1>
      {sourceError ? (
        <AchievementsError message={`${sourceError.title}. Check your connection and reload the page.`} />
      ) : !rows || settings.status === "loading" ? (
        <AchievementsSkeleton />
      ) : (
        <>
          {settings.status === "error" && (
            <p role="status" className="text-xs text-[var(--muted-foreground)]" data-testid="compare-settings-error">
              Your team&apos;s custom achievements couldn&apos;t be loaded, so only the built-in ones are shown.
            </p>
          )}
          <AchievementsCompareView name={shownName(member)} rows={rows} />
        </>
      )}
    </div>
  );
}
