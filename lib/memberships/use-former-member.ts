"use client";

import { useEffect, useState } from "react";
import { pastMembersAccess } from "@/components/assignments/past-members-access";
import { getDoc } from "@/lib/firebase/metered";
import { db, isFirebaseConfigured } from "@/lib/firebase/client";
import { programDoc } from "@/lib/firebase/paths";
import { reportFirestoreError } from "@/lib/firestore-errors";
import { useAccountState } from "@/lib/account-state";
import { useMembershipsEnabled } from "@/lib/memberships/client";
import { membershipKey, readMembership, type MembershipDoc } from "@/lib/memberships/model";
import { formerMemberNote, formerMemberOf, type FormerMemberNote } from "@/lib/memberships/past-member";
import { usePermissions } from "@/lib/permissions";
import { useProgram } from "@/lib/program/context";
import type { TeamMember } from "@/lib/team-members";

export type FormerMemberState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "none" }
  | { status: "found"; member: TeamMember; note: FormerMemberNote };

const IDLE: FormerMemberState = { status: "idle" };

/**
 * T-055: the person behind a profile link who is no longer on the roster, as a former member of this team. ONE document read (`memberships/{teamId}_{uid}`),
 * made only when `wanted` (the roster has loaded and does not list the person), the memberships switch is ON, and the viewer is an active admin whose own
 * membership is VERIFIED (the rule that lets anyone read a past membership; `pastMembersAccess` mirrors it). Anyone else, or a failed read, gets "none": the
 * profile page then says it could not find the person, as before. A failed read is reported, never shown as an empty profile.
 */
export function useFormerMember(uid: string, teamId: string | null, wanted: boolean): FormerMemberState {
  const program = useProgram();
  const enabled = useMembershipsEnabled();
  const { isAdmin } = usePermissions();
  const account = useAccountState();
  const mine = teamId ? account.memberships.find((m) => m.teamId === teamId) : undefined;
  const allowed = enabled && wanted && !!teamId && pastMembersAccess({ enabled, isAdmin, membership: mine }) === "verified";
  const [held, setHeld] = useState<{ key: string; state: FormerMemberState } | null>(null);
  const key = allowed && teamId ? `${program}|${teamId}|${uid}` : null;

  useEffect(() => {
    if (!key || !teamId || !isFirebaseConfigured()) return;
    const id = membershipKey(teamId, uid);
    if (!id.ok) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHeld({ key, state: { status: "none" } });
      return;
    }
    let alive = true;
    getDoc(programDoc(db, program, "memberships", id.id)).then(
      (snap) => {
        if (!alive) return;
        const m: MembershipDoc | null = snap.exists() ? readMembership(snap.data()) : null;
        const member = formerMemberOf(m, uid, teamId);
        setHeld({ key, state: member && m ? { status: "found", member, note: formerMemberNote(m) } : { status: "none" } });
      },
      (err) => {
        if (!alive) return;
        reportFirestoreError("Couldn't load the former member", err, `${program} memberships/${id.id}`);
        setHeld({ key, state: { status: "none" } });
      }
    );
    return () => {
      alive = false;
    };
  }, [key, program, teamId, uid]);

  if (!key) return IDLE;
  return held?.key === key ? held.state : { status: "loading" };
}
