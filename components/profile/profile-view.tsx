"use client";

import { useMemo, useState } from "react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { LoadError } from "@/components/practice/load-error";
import { ProfileBody } from "@/components/profile/profile-body";
import { BackLink, ProfileScreen } from "@/components/profile/profile-screen";
import { ProfileActivitySkeleton, ProfileHeaderSkeleton } from "@/components/profile/profile-sections";
import { useAchievementConfig, useAchievementItems } from "@/lib/achievements/use-achievements";
import { earnedKey } from "@/lib/achievements/earned-notice";
import { EarnedAchievementNotice } from "@/components/achievements/earned-notice";
import { withPerson, type FormerMemberNote } from "@/lib/memberships/past-member";
import { useFormerMember } from "@/lib/memberships/use-former-member";
import { MEMBERSHIP_TEXT } from "@/lib/memberships/strings";
import { useActiveEvents } from "@/lib/active-event";
import { useAuth } from "@/lib/auth";
import { eventLabel, withEventYear } from "@/lib/events/names";
import { useEventNames } from "@/lib/events/use-event-names";
import { usePermissions } from "@/lib/permissions";
import { useAdminsSeeAllProfiles } from "@/lib/profile/admins-see-all";
import type { ProfileDoc } from "@/lib/profile/model";
import { clearProfileText, useProfile } from "@/lib/profile/service";
import { ProfileProgramButtons } from "@/components/profile/profile-program-buttons";
import { EVENT_CONFIG } from "@/config/event";
import { currentSeasonFor } from "@/lib/events/event-status";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { assignedEventCodes, teamAssignedEventCodes } from "@/lib/profile/assigned-events";
import { computeProfileStats, eventTargetProgress } from "@/lib/profile/stats";
import { useTeamAssignmentDocs } from "@/lib/team-assignments/store";
import { useScoutStatsSources } from "@/lib/scout-stats/use-scout-stats";
import { useScoutTargets } from "@/lib/scout-status/store";
import { useTeamAssignmentSlots } from "@/lib/scout-status/use-assignments";
import { useTeamMembers, type TeamMember } from "@/lib/team-members";

/**
 * A member's profile page (P25), for /people/:uid and /profile (your own).
 *
 * Privacy: the rules decide what can be read (firestore.rules, profiles/{uid}); this page also never mounts the
 * activity section for a private profile, so a non-admin teammate's browser doesn't even load it. The limits are
 * stated honestly in Settings: privacy covers this page and the profile's own text, not the underlying scouting data.
 */
export function ProfileView({ uid }: { uid: string }) {
  const { user, profile: me } = useAuth();
  const teamId = me?.teamId ?? null;
  const { members, loaded: membersLoaded, error: membersError } = useTeamMembers(teamId);
  const state = useProfile(uid, teamId);
  const rosterMember = members.find((m) => m.uid === uid) ?? null;
  // T-055: someone who left or was removed is not on the roster but keeps their profile. A verified admin opens it from the membership snapshot.
  const former = useFormerMember(uid, teamId, membersLoaded && !rosterMember);
  const member = rosterMember ?? (former.status === "found" ? former.member : null);
  const { isPlatformOwner } = usePermissions();
  const adminsSeeAll = useAdminsSeeAllProfiles();
  if (!membersLoaded || state.status === "loading" || former.status === "loading") {
    return (
      <div className="flex flex-col gap-6" data-testid="profile-loading">
        <ProfileHeaderSkeleton />
        <ProfileActivitySkeleton />
      </div>
    );
  }

  // T-260: a roster read that failed (for example the daily read limit) is said as such, never as "We couldn't find that person".
  if (!member && membersError) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink />
        <LoadError failure={membersError} />
      </div>
    );
  }

  if (!member) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink />
        <GlassPanel data-testid="profile-not-found" className="py-10 text-center">
          <h1 className="text-lg font-semibold">We couldn&apos;t find that person</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">They may not be on your team, or the link may be out of date.</p>
        </GlassPanel>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className="flex flex-col gap-4">
        <BackLink />
        <GlassPanel data-testid="profile-error" className="py-10 text-center text-sm text-[var(--muted-foreground)]">
          Couldn&apos;t load this profile. Check your connection and reload the page.
        </GlassPanel>
      </div>
    );
  }

  const profile = state.status === "ready" ? state.profile : null;

  return (
    <div className="flex flex-col gap-4">
      {/* T-050: one profile for every program; the stats below follow the selected program. */}
      <ProfileProgramButtons uid={uid} viewerUid={user?.uid ?? null} />
      <ProfileScreen
        key={uid}
        member={member}
        profile={profile}
        denied={state.status === "denied"}
        viewer={{ uid: user?.uid ?? "", isAdmin: !!me?.isAdmin, isPlatformOwner: isPlatformOwner }}
        adminsSeeAll={adminsSeeAll}
        renderFull={({ canModerate, isSelf }) => (
          <>
            {former.status === "found" && !rosterMember && <FormerMemberBanner note={former.note} />}
            <ProfileFull key={uid} member={member} profile={profile} teamId={teamId} isSelf={isSelf} canModerate={canModerate} />
          </>
        )}
      />
    </div>
  );
}

/** A profile kept after the person left the team: said once at the top, with when and how. Their scouting data is still the team's, so nothing else changes. */
function FormerMemberBanner({ note }: { note: FormerMemberNote }) {
  const when = note.leftAt ? new Date(note.leftAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : null;
  return (
    <p data-testid="former-member-banner" role="status" className="glass-card px-4 py-3 text-sm text-[var(--muted-foreground)]">
      {MEMBERSHIP_TEXT.past.formerBanner(note.how === "removed", when)}
    </p>
  );
}

/** The part that loads the team's scouting data: only mounted when the viewer may see this profile. */
function ProfileFull({ member, profile, teamId, isSelf, canModerate }: { member: TeamMember; profile: ProfileDoc | null; teamId: string | null; isSelf: boolean; canModerate: boolean }) {
  const { user, profile: me } = useAuth();
  const program = useProgram();
  const { event: eventRules } = useProgramConfig();
  const sources = useScoutStatsSources(teamId);
  // Names and the target event come from every selected event, archived ones included (a cross-event view).
  const { allEvents: activeEvents, storedPrimaryCode: primaryCode } = useActiveEvents();
  const targets = useScoutTargets(teamId);
  const { slotsByEvent, loaded: slotsLoaded } = useTeamAssignmentSlots(teamId);
  const { docs: teamAssignmentDocs, loaded: teamDocsLoaded } = useTeamAssignmentDocs(teamId);
  // Fixed once per visit: "5 minutes ago" doesn't need to tick, and a render shouldn't read the clock.
  const [nowMs] = useState(() => Date.now());
  // "Events attended" comes from Assignments (T-054): the events where a published match, pit or team strategy assignment names this member.
  const assigned = useMemo(() => assignedEventCodes({ uid: member.uid, slotsByEvent, teamDocs: teamAssignmentDocs }), [member.uid, slotsByEvent, teamAssignmentDocs]);
  const teamAssigned = useMemo(() => teamAssignedEventCodes({ slotsByEvent, teamDocs: teamAssignmentDocs }), [slotsByEvent, teamAssignmentDocs]);

  const stats = useMemo(
    () =>
      sources.loaded && slotsLoaded && teamDocsLoaded
        ? computeProfileStats({
            uid: member.uid,
            // A former member is not on the roster: the stats engine needs a row for them (their entries and sessions stay on the team).
            members: withPerson(sources.members, member),
            sessions: sources.sessions,
            entries: sources.entries,
            libraryMatchesById: sources.libraryMatchesById,
            attendance: sources.attendance,
            assignedEventCodes: assigned,
            teamAssignedEventCodes: teamAssigned,
            now: new Date(nowMs),
            // The Events card shows the program's current season (calendar year or start year, from its config), keys compared in one spelling.
            eventScope: { season: currentSeasonFor(eventRules.seasonKind, nowMs, EVENT_CONFIG.season), keyShape: eventRules.keyShape },
          })
        : null,
    [sources.loaded, slotsLoaded, teamDocsLoaded, sources.members, sources.sessions, sources.entries, sources.libraryMatchesById, sources.attendance, assigned, teamAssigned, member, nowMs, eventRules.seasonKind, eventRules.keyShape]
  );

  // Events outside the active list (older data) are named through the shared chain too, never shown as a bare key.
  const statEventCodes = useMemo(() => stats?.events.map((e) => e.eventCode) ?? [], [stats]);
  const statEventNames = useEventNames(statEventCodes);
  const eventName = (code: string) => withEventYear(activeEvents.find((e) => e.code === code)?.name ?? statEventNames[code]?.name ?? eventLabel({ key: code }), code);
  const settings = useAchievementConfig(true);
  const achievements = useAchievementItems(stats?.achievementFacts ?? null, settings.config);
  const ready = stats !== null && targets.loaded && slotsLoaded && settings.status !== "loading";

  // The event whose target to show: the primary active one, when this member is part of it (attending, has entries or a target).
  const target = useMemo(() => {
    if (!ready || !stats || !primaryCode) return null;
    const progress = eventTargetProgress({ uid: member.uid, eventCode: primaryCode, entries: sources.entries, setup: targets.setups.get(primaryCode) ?? null, slots: slotsByEvent.get(primaryCode) });
    const involved = progress.target !== null || progress.entries > 0 || stats.events.some((e) => e.eventCode === primaryCode);
    return involved ? progress : null;
  }, [ready, primaryCode, member.uid, sources.entries, targets.setups, slotsByEvent, stats]);

  // T-322: your own profile announces achievements earned since this browser last looked (this program's work; the Achievements page can add other programs').
  const earned = useMemo(() => (isSelf && ready && achievements ? achievements.filter((i) => i.progress.earned).map((i) => ({ key: earnedKey(i, program), name: i.def.name })) : null), [isSelf, ready, achievements, program]);

  return (
    <>
    {isSelf && <EarnedAchievementNotice uid={member.uid} earned={earned} />}
    <ProfileBody
      member={member}
      profile={profile}
      isSelf={isSelf}
      stats={ready ? stats : null}
      achievements={ready ? achievements : null}
      nowMs={nowMs}
      eventName={eventName}
      target={target}
      targetEventName={primaryCode ? eventName(primaryCode) : null}
      canModerate={canModerate}
      onClear={profile && user && me ? () => clearProfileText({ teamId: me.teamId, uid: user.uid, name: me.name }, { uid: member.uid, name: member.name, bio: profile.bio, pronouns: profile.pronouns }, program) : undefined}
    />
    </>
  );
}
