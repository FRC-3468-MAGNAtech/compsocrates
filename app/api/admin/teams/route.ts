import { NextResponse } from "next/server";
import { getAdminFirestore } from "@/lib/firebase/admin";
import { meterDb } from "@/lib/server/read-meter";
import { verifyBearerToken } from "@/lib/server/require-user";
import { isPlatformOwnerToken } from "@/lib/server/owner-admin";
import { parseProgram } from "@/lib/server/memberships";
import { PROGRAMS } from "@/config/programs";
import { DEFAULT_PROGRAM, type ProgramId } from "@/config/programs/types";
import { programPath } from "@/lib/firebase/paths";
import { teamOwnerUid } from "@/lib/memberships/flows";
import { readTeamIdentity } from "@/lib/team-number";

/**
 * P20: the list behind Admin Panel > Recovery (platform owner only): every team account's number and name, who owns it, and
 * its **admins** (the only people ownership can be moved to), so a platform owner can force-transfer an account whose
 * owner is gone. Deliberately minimal: no scouting data, no non-admin members, no join codes.
 *
 * One implementation for every program (`?program=`; none means the default program, so an older open page behaves as before; an unknown program is a 400):
 * the collections come from `programPath`, the owner from the program's `membership.flows.ownerFields`, an admin from `membership.userFields.isAdmin`
 * (plus the program's `legacyAdminRole`, where it has one). Nothing here reads another program's documents.
 */
type Admin = { uid: string; name: string; email: string };

export async function GET(request: Request) {
  const decoded = await verifyBearerToken(request);
  if (!decoded) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  if (!isPlatformOwnerToken(decoded)) return NextResponse.json({ ok: false, error: "Only the platform owner can see this." }, { status: 403 });
  const requested = new URL(request.url).searchParams.get("program");
  const parsed = requested === null ? ({ ok: true, program: DEFAULT_PROGRAM } as const) : parseProgram(requested);
  if (!parsed.ok) return NextResponse.json({ ok: false, code: parsed.code, error: parsed.error }, { status: parsed.status });
  const program: ProgramId = parsed.program;
  const db = meterDb(getAdminFirestore(), "api/admin/teams");
  if (!db) return NextResponse.json({ ok: false, error: "Server isn't configured." }, { status: 503 });

  const { userFields, flows } = PROGRAMS[program].membership;
  const users = db.collection(programPath(program, "users"));
  // Admins by the program's admin flag, and by its legacy admin role where it has one (CS: `role == "coach"`, which the production rules also treat as admin, D6).
  const [teamsSnap, adminsSnap, legacySnap] = await Promise.all([
    db.collection(programPath(program, "teams")).get(),
    users.where(userFields.isAdmin, "==", true).get(),
    flows.legacyAdminRole ? users.where(userFields.role, "==", flows.legacyAdminRole).get() : Promise.resolve(null),
  ]);
  // A person's `teamId` names the team document as written. The CS data also has hand-typed codes in another letter case, so when no team has that exact id the
  // person is matched to the one team whose id differs only in case (never when that is ambiguous).
  const ids = new Set(teamsSnap.docs.map((d) => d.id));
  const byFolded = new Map<string, string[]>();
  for (const id of ids) byFolded.set(id.toUpperCase(), [...(byFolded.get(id.toUpperCase()) ?? []), id]);
  const resolve = (teamId: string): string | null => {
    if (ids.has(teamId)) return teamId;
    const same = byFolded.get(teamId.toUpperCase()) ?? [];
    return same.length === 1 ? same[0] : null;
  };
  const byTeam = new Map<string, Admin[]>();
  const seen = new Set<string>();
  for (const d of [...adminsSnap.docs, ...(legacySnap?.docs ?? [])]) {
    if (seen.has(d.id)) continue;
    seen.add(d.id);
    const data = d.data();
    const teamId = resolve(typeof data.teamId === "string" ? data.teamId.trim() : "");
    if (!teamId) continue;
    const list = byTeam.get(teamId) ?? [];
    list.push({ uid: d.id, name: String(data.displayName ?? data.name ?? ""), email: String(data.email ?? "") });
    byTeam.set(teamId, list);
  }

  const teams = teamsSnap.docs.map((d) => {
    const data = d.data();
    const admins = byTeam.get(d.id) ?? [];
    const ownerUid = teamOwnerUid(program, data) || null;
    const identity = readTeamIdentity(data);
    return {
      teamId: d.id,
      accountName: typeof data.accountName === "string" ? data.accountName : null,
      teamNumber: identity.number,
      teamName: identity.name,
      ownerUid,
      ownerName: admins.find((a) => a.uid === ownerUid)?.name ?? null,
      admins,
    };
  });
  teams.sort((a, b) => (a.teamNumber ?? 0) - (b.teamNumber ?? 0));
  return NextResponse.json({ ok: true, teams });
}
