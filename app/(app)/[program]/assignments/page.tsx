"use client";

import { useMemo, useState } from "react";
import { CalendarCheck, Check, Pencil, Plus, Shuffle, Undo2 } from "lucide-react";
import { ClearScheduleButton } from "@/components/assignments/clear-schedule-button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { MemberMultiSelect } from "@/components/assignments/member-multiselect";
import { RandomizeModal } from "@/components/assignments/randomize-modal";
import { AddAssignmentDialog } from "@/components/assignments/add-assignment-dialog";
import { slotCounts, withManualMatch, type ManualMatchInput } from "@/lib/scheduler/manual";
import type { MatchType } from "@/lib/events/types";
import { allianceSlots } from "@/config/alliance";
import { allianceRoleIds, allianceRoleLabel } from "@/lib/forms/alliance-role";
import { seasonOfYear } from "@/lib/forms/form-season";
import { ScheduleGrid } from "@/components/assignments/schedule-grid";
import { TeamAssignmentsPanel } from "@/components/assignments/team-assignments-connected";
import type { TeamAssignKind } from "@/lib/team-assignments/model";
import { useAuth } from "@/lib/auth";
import { usePermissions } from "@/lib/permissions";
import { useActiveEvents } from "@/lib/active-event";
import { orderPrimaryFirst } from "@/lib/active-events";
import { assignmentEventGroups } from "@/lib/events/archive";
import { Switch } from "@/components/ui/switch";
import type { EventInfo } from "@/lib/events/types";
import { useTeamMembers } from "@/lib/team-members";
import { useEventAttendance, setEventAttendance } from "@/lib/event-attendance";
import { clearAssignments, saveMatchAssignments, publishAssignments, swapAssignmentSlot, undoAssignments, useAssignments, type AssignmentMatchSource, type AssignmentSettings, type AssignmentVersion } from "@/lib/assignments";
import { useEventQuery } from "@/lib/events/use-event-query";
import { getEvents } from "@/lib/events/actions";
import { getMatchesForEvent } from "@/lib/events/matches-client";
import { useLibraryMatchesBySeason } from "@/lib/match-library";
import { getEnabledSeasons } from "@/lib/seasons";
import { useForms } from "@/lib/forms/forms-context";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { scopedKey } from "@/lib/program/paths";
import { DIFFICULTY_LABELS, type Difficulty } from "@/lib/difficulty";
import { eventMatchesToInputs, libraryMatchesToInputs } from "@/lib/scheduler/sources";
import { withAssignedInputs } from "@/lib/scheduler/known-matches";
import type { MatchInput, ScheduleResult, SlotId } from "@/lib/scheduler/types";
import { useEventName } from "@/lib/events/use-event-names";
import { PastMembersSection } from "@/components/assignments/past-members-section";
import { eventTitle } from "@/lib/events/names";
import { compareByLevel, finalsMatchNumbers, levelMatchLabel } from "@/lib/scout-status/categories";

/** P31: the three kinds of assignment. Match Scouting is the original schedule; Pit Scouting and Team Strategy hand out teams. */
type AssignmentTab = "match" | TeamAssignKind;
const TAB_LABELS: Record<AssignmentTab, string> = { match: "Match Scouting", pit: "Pit Scouting", teamStrategy: "Team Strategy" };

/** Which match sources the active program can serve: its own event schedule always; the practice library and live scouting where those are connected. */
function matchSourceConnected(source: AssignmentMatchSource, features: { library: boolean; live: boolean }): boolean {
  return source === "event" || (source === "practice" ? features.library : features.live);
}

const MATCH_SOURCE_LABELS: Record<AssignmentMatchSource, string> = {
  event: "Event schedule",
  practice: "Practice library",
  live: "Live",
};

export default function AssignmentsPage() {
  const { user, profile } = useAuth();
  const program = useProgram();
  const { connection: { features }, event: { allianceSize } } = useProgramConfig();
  // P26: anyone who can open Assignments (admins, Lead Scouts by default, or anyone an admin granted) edits it: the rules follow the same access.
  const { can } = usePermissions();
  const canEdit = can("editAssignments");
  const teamId = profile?.teamId ?? null;
  const { events: activeEvents, primaryCode, archivedEvents } = useActiveEvents();
  // Active events (primary first) lead the picker; the rest of the season's events follow. Archived events join only while the switch is on.
  const activeOptions = useMemo(() => orderPrimaryFirst({ events: activeEvents, primaryCode }), [activeEvents, primaryCode]);
  const [showArchived, setShowArchived] = useState(false);

  const [eventOverride, setEventOverride] = useState<string | null>(null);
  const eventCode = eventOverride ?? primaryCode ?? null;
  // An archived event opened through the switch keeps its own season (its matches and names are that season's).
  const activeSelected = activeOptions.find((e) => e.code === eventCode) ?? archivedEvents.find((e) => e.code === eventCode) ?? null;
  const forms = useForms();
  const season = activeSelected?.season ?? forms.defaultApiSeason;

  const eventsQuery = useEventQuery(scopedKey(program, `assignments-events:${season}`), () => getEvents({ season }, program));
  const groups = useMemo(
    () => assignmentEventGroups<EventInfo>({ current: activeOptions, archived: archivedEvents, other: eventsQuery.data ?? [], showArchived }),
    [activeOptions, archivedEvents, eventsQuery.data, showArchived]
  );
  const otherEvents: EventInfo[] = groups.other;
  const selectedEventHint = activeSelected?.name ?? eventsQuery.data?.find((e) => e.code === eventCode)?.name;
  const resolvedSelectedName = useEventName(eventCode ?? "", { name: selectedEventHint });
  const selectedEventName = eventCode ? resolvedSelectedName.displayName : "Pick an event";

  const { members, loaded: membersLoaded } = useTeamMembers(teamId, { live: true });
  const { attendance, loaded: attendanceLoaded } = useEventAttendance(teamId, eventCode);
  const { assignments, loaded: assignmentsLoaded } = useAssignments(teamId, eventCode);
  const publishedSlots = assignments?.current?.slots;

  const [attendingUids, setAttendingUids] = useState<string[] | null>(null);
  const attendanceUids = attendance?.uids;
  const effectiveAttendingUids = useMemo(() => attendingUids ?? attendanceUids ?? [], [attendingUids, attendanceUids]);
  const [savingAttendance, setSavingAttendance] = useState(false);

  const [tab, setTab] = useState<AssignmentTab>("match");
  const [matchSource, setMatchSource] = useState<AssignmentMatchSource>("event");
  const [librarySeasonId, setLibrarySeasonId] = useState(forms.defaultSeasonId);
  const [libraryDifficulty, setLibraryDifficulty] = useState<Difficulty>("medium");

  const qualQuery = useEventQuery(
    matchSource !== "practice" && eventCode ? scopedKey(program, `assign:${eventCode}:Q:${season}`) : null,
    () => getMatchesForEvent(eventCode!, "Qualification", season, program)
  );
  const playoffQuery = useEventQuery(
    matchSource !== "practice" && eventCode ? scopedKey(program, `assign:${eventCode}:F:${season}`) : null,
    () => getMatchesForEvent(eventCode!, "Playoff", season, program)
  );
  const practiceTypeQuery = useEventQuery(
    matchSource !== "practice" && eventCode ? scopedKey(program, `assign:${eventCode}:P:${season}`) : null,
    () => getMatchesForEvent(eventCode!, "Practice", season, program)
  );
  const { matches: libraryMatches } = useLibraryMatchesBySeason(matchSource === "practice" ? librarySeasonId : null);

  const candidateMatches: MatchInput[] = useMemo(() => {
    if (matchSource === "practice") return libraryMatchesToInputs(libraryMatches, libraryDifficulty);
    const official = [...(qualQuery.data ?? []), ...(playoffQuery.data ?? []), ...(practiceTypeQuery.data ?? [])];
    // T-340: the schedule also has the matches assigned by hand (their known teams), so a Randomize keeps them and the dialog opens them with their teams
    return withAssignedInputs(eventMatchesToInputs(official), publishedSlots ?? []);
  }, [matchSource, libraryMatches, libraryDifficulty, qualQuery.data, playoffQuery.data, practiceTypeQuery.data, publishedSlots]);

  const attendingMembers = useMemo(() => members.filter((m) => effectiveAttendingUids.includes(m.uid)), [members, effectiveAttendingUids]);

  const [randomizeOpen, setRandomizeOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [draft, setDraft] = useState<{ settings: AssignmentSettings; result: ScheduleResult } | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [undoing, setUndoing] = useState(false);
  // T-376: the published match schedule is changed in an Edit mode, a cell at a time (each change saves at once).
  const [editingSchedule, setEditingSchedule] = useState(false);
  // T-406: the published match open in the whole-match editor.
  const [editMatch, setEditMatch] = useState<{ matchType: MatchType; matchNumber: number; label: string } | null>(null);

  const handleSaveAttendance = async () => {
    if (!teamId || !eventCode) return;
    setSavingAttendance(true);
    try {
      // The program goes along so a namespaced program writes its own attendance document (it used to fall through to the FRC path).
      await setEventAttendance(teamId, eventCode, effectiveAttendingUids, program);
      setAttendingUids(null);
    } finally {
      setSavingAttendance(false);
    }
  };

  const handleGenerated = (settings: AssignmentSettings, result: ScheduleResult) => {
    setDraft({ settings, result });
  };

  const handlePublish = async () => {
    if (!teamId || !eventCode || !draft || !user) return;
    setPublishing(true);
    try {
      const version: AssignmentVersion = {
        generatedBy: user.uid,
        generatedAt: new Date().toISOString(),
        settings: draft.settings,
        slots: draft.result.slots,
        counts: draft.result.counts,
        fair: draft.result.fair,
        warning: draft.result.warning,
      };
      await publishAssignments(teamId, eventCode, version, program);
      setDraft(null);
    } finally {
      setPublishing(false);
    }
  };

  const handleUndo = async () => {
    if (!teamId || !eventCode) return;
    setUndoing(true);
    try {
      await undoAssignments(teamId, eventCode, program);
    } finally {
      setUndoing(false);
    }
  };

  const handleSwap = (matchType: string, matchNumber: number, slot: SlotId, newScoutUid: string | null) => {
    if (!teamId || !eventCode) return;
    void swapAssignmentSlot(teamId, eventCode, matchType as never, matchNumber, slot, newScoutUid, assignments?.current?.slots, program);
  };

  // T-333 / T-334: a match assigned by hand goes into the open draft (published with it), else straight into the published schedule
  const handleSaveMatch = async (input: ManualMatchInput) => {
    if (!teamId || !eventCode) return;
    if (draft) {
      const slots = withManualMatch(draft.result.slots, input);
      const { counts, fair } = slotCounts(slots);
      setDraft({ settings: draft.settings, result: { ...draft.result, slots, counts, fair } });
      return;
    }
    await saveMatchAssignments(teamId, eventCode, input, assignments?.current ?? null, program);
  };
  // T-406: an edited match always goes to the published schedule (the grid being edited), even with a draft open.
  const handleSaveEditedMatch = async (input: ManualMatchInput) => {
    if (!teamId || !eventCode) return;
    await saveMatchAssignments(teamId, eventCode, input, assignments?.current ?? null, program);
  };
  // T-335: the program's positions (a two-robot program gets two per alliance); T-336: the roles the event's form splits alliance objectives into
  const programSlotIds = allianceSlots(allianceSize) as SlotId[];
  const eventForm = forms.activeFormFor(seasonOfYear(forms.seasons, season)?.id ?? forms.defaultSeasonId);
  const manualRoles = allianceRoleIds(eventForm).map((id) => ({ id, label: allianceRoleLabel(eventForm, id) }));

  // T-358, T-359: the final series is F, the rest of the bracket SF (from the event's playoff series; the grid falls back to the highest number without them)
  const finals = finalsMatchNumbers((playoffQuery.data ?? []).map((m) => ({ matchType: m.type, matchNumber: m.matchNumber, series: m.series })));
  const myAssignments = !assignments?.current || !user ? [] : assignments.current.slots.filter((s) => s.scoutUid === user.uid).sort(compareByLevel(finals));

  if (!canEdit) {
    return (
      <div className="flex flex-col gap-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Assignments</h1>
          <p className="text-sm text-[var(--muted-foreground)]">Who&apos;s scouting which robot, for {eventCode ? selectedEventName : "the active event"}.</p>
        </div>
        <GlassPanel className="flex flex-col gap-4">
          <h2 className="text-base font-semibold">Your assignments</h2>
          {myAssignments.length === 0 ? (
            <p className="text-sm text-[var(--muted-foreground)]">No assignments yet.</p>
          ) : (
            <div className="flex flex-col gap-2">
              {myAssignments.map((s, i) => (
                <div key={i} className="glass-card flex items-center gap-3 p-3 text-sm">
                  <Badge variant="glass" className="font-mono">
                    {levelMatchLabel(s, finals.size > 0 ? finals : finalsMatchNumbers(myAssignments))}
                  </Badge>
                  <span>Team {s.teamNumber}</span>
                  <span className="text-[var(--muted-foreground)]">{s.slot}</span>
                </div>
              ))}
            </div>
          )}
        </GlassPanel>
        {eventCode && (
          <>
            <TeamAssignmentsPanel kind="pit" eventCode={eventCode} season={season} members={members} attendingUids={effectiveAttendingUids} canEdit={false} />
            <TeamAssignmentsPanel kind="teamStrategy" eventCode={eventCode} season={season} members={members} attendingUids={effectiveAttendingUids} canEdit={false} />
          </>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Assignments</h1>
          <p className="text-sm text-[var(--muted-foreground)]">Attendance and the scouting schedule for one event.</p>
        </div>
        <div className="w-full sm:w-64">
          <Label htmlFor="assignments-event">Event</Label>
          <Select value={eventCode ?? ""} onValueChange={setEventOverride}>
            <SelectTrigger id="assignments-event">
              <SelectValue>{selectedEventName}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {activeOptions.map((e) => (
                <SelectItem key={e.code} value={e.code}>
                  {e.code === primaryCode ? "★ " : ""}
                  {eventTitle(e)}
                </SelectItem>
              ))}
              {activeOptions.length > 0 && otherEvents.length > 0 && (
                <div className="mx-2 my-1 border-t border-[var(--glass-border)] px-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                  Other events
                </div>
              )}
              {/* Owner, 2026-12-14: each group sits under its own heading (the other events used to follow the archived ones). */}
              {otherEvents.map((e) => (
                <SelectItem key={e.code} value={e.code}>
                  {eventTitle(e)}
                </SelectItem>
              ))}
              {groups.archived.length > 0 && (
                <div className="mx-2 my-1 border-t border-[var(--glass-border)] px-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                  Archived events
                </div>
              )}
              {groups.archived.map((e) => (
                <SelectItem key={e.code} value={e.code}>
                  {eventTitle(e)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {archivedEvents.length > 0 && (
            <div className="mt-2 flex min-h-11 items-center gap-3">
              <Switch id="assignments-show-archived" checked={showArchived} onCheckedChange={setShowArchived} />
              <Label htmlFor="assignments-show-archived">Show archived events</Label>
            </div>
          )}
        </div>
      </div>

      {!eventCode ? (
        <GlassPanel className="py-10 text-center text-sm text-[var(--muted-foreground)]">
          <CalendarCheck className="mx-auto mb-2 h-6 w-6" />
          Pick an event to manage its attendance and schedule.
        </GlassPanel>
      ) : (
        <>
          <GlassPanel className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Attendance</h2>
              <Button size="sm" disabled={savingAttendance || !membersLoaded} onClick={handleSaveAttendance}>
                {savingAttendance ? "Saving…" : "Save attendance"}
              </Button>
            </div>
            {!membersLoaded || !attendanceLoaded ? (
              <div className="glass-card h-24 animate-pulse" />
            ) : (
              <MemberMultiSelect members={members} selected={effectiveAttendingUids} onChange={setAttendingUids} />
            )}
          </GlassPanel>

          <Tabs value={tab} onValueChange={(v) => setTab(v as AssignmentTab)}>
            <TabsList aria-label="What to assign">
              {(Object.keys(TAB_LABELS) as AssignmentTab[]).map((t) => (
                <TabsTrigger key={t} value={t} data-testid={`assign-tab-${t}`}>
                  {TAB_LABELS[t]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          {tab !== "match" && <TeamAssignmentsPanel key={`${eventCode}-${tab}`} kind={tab} eventCode={eventCode} season={season} members={members} attendingUids={effectiveAttendingUids} canEdit />}

          {tab === "match" && (
          <GlassPanel className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold">Schedule</h2>
              <div className="flex flex-wrap gap-2">
                {/* T-333: for a schedule that cannot be reached, or is only partly known (not for practice-library matches) */}
                {matchSource !== "practice" && (
                  <Button variant="glass" className="gap-2" onClick={() => setAddOpen(true)} disabled={!membersLoaded || members.length === 0} data-testid="add-assignment">
                    <Plus className="h-4 w-4" /> Assign a match
                  </Button>
                )}
                <Button className="gap-2" onClick={() => setRandomizeOpen(true)} disabled={attendingMembers.length === 0}>
                  <Shuffle className="h-4 w-4" /> Randomize
                </Button>
              </div>
            </div>

            <Tabs value={matchSource} onValueChange={(v) => setMatchSource(v as AssignmentMatchSource)}>
              <TabsList>
                {(Object.keys(MATCH_SOURCE_LABELS) as AssignmentMatchSource[]).filter((s) => matchSourceConnected(s, features)).map((s) => (
                  <TabsTrigger key={s} value={s}>
                    {MATCH_SOURCE_LABELS[s]}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>

            {matchSource === "practice" && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="library-season">Season</Label>
                  <Select value={librarySeasonId} onValueChange={setLibrarySeasonId}>
                    <SelectTrigger id="library-season">
                      <SelectValue>{getEnabledSeasons().find((s) => s.id === librarySeasonId)?.name}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {getEnabledSeasons().map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="library-difficulty">Difficulty</Label>
                  <Select value={libraryDifficulty} onValueChange={(v) => setLibraryDifficulty(v as Difficulty)}>
                    <SelectTrigger id="library-difficulty">
                      <SelectValue>{DIFFICULTY_LABELS[libraryDifficulty]}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {(["easy", "medium", "hard"] as Difficulty[]).map((d) => (
                        <SelectItem key={d} value={d}>
                          {DIFFICULTY_LABELS[d]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}

            {draft ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <Badge variant="warning">Unpublished draft</Badge>
                  <div className="flex gap-2">
                    <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
                      Discard
                    </Button>
                    <Button size="sm" disabled={publishing} onClick={handlePublish}>
                      {publishing ? "Publishing…" : "Save / Publish"}
                    </Button>
                  </div>
                </div>
                <ScheduleGrid version={draft.result} members={members} finals={finals} />
              </div>
            ) : assignmentsLoaded && assignments?.current ? (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-[var(--muted-foreground)]">
                    Published {new Date(assignments.current.generatedAt).toLocaleString()}
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <Button variant={editingSchedule ? "primary" : "glass"} size="sm" className="gap-1.5" onClick={() => setEditingSchedule((v) => !v)} aria-pressed={editingSchedule} data-testid="edit-schedule">
                      {editingSchedule ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />} {editingSchedule ? "Done editing" : "Edit assignments"}
                    </Button>
                    {assignments.previous && (
                      <Button variant="ghost" size="sm" className="gap-1.5" disabled={undoing} onClick={handleUndo}>
                        <Undo2 className="h-3.5 w-3.5" /> Undo to previous version
                      </Button>
                    )}
                    <ClearScheduleButton
                      what="match schedule"
                      onConfirm={async () => {
                        if (!teamId || !eventCode) return;
                        await clearAssignments(teamId, eventCode, program);
                        setEditingSchedule(false);
                      }}
                    />
                  </div>
                </div>
                {editingSchedule && <p className="text-xs text-[var(--muted-foreground)]">Tap a name to pick who scouts that robot, or tap a match to change its teams, scouts and roles. Each change saves right away.</p>}
                <ScheduleGrid version={assignments.current} members={members} onSwap={editingSchedule ? handleSwap : undefined} onEditMatch={editingSchedule ? (matchType, matchNumber, label) => setEditMatch({ matchType, matchNumber, label }) : undefined} finals={finals} />
              </div>
            ) : assignmentsLoaded && assignments?.previous ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm text-[var(--muted-foreground)]">The published schedule was cleared.</p>
                <Button variant="ghost" size="sm" className="gap-1.5" disabled={undoing} onClick={handleUndo} data-testid="undo-clear">
                  <Undo2 className="h-3.5 w-3.5" /> Undo
                </Button>
              </div>
            ) : (
              <p className="text-sm text-[var(--muted-foreground)]">No schedule published yet for this event.</p>
            )}
          </GlassPanel>
          )}
        </>
      )}

      {/* Memberships build 2: people who left or were removed (collapsed, active admins only, hidden while the memberships switch is OFF). */}
      {teamId && <PastMembersSection teamId={teamId} />}

      <AddAssignmentDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        members={members}
        attendingUids={effectiveAttendingUids}
        scheduled={matchSource === "practice" ? [] : candidateMatches}
        slots={draft?.result.slots ?? assignments?.current?.slots ?? []}
        slotIds={programSlotIds}
        roles={manualRoles}
        onSave={handleSaveMatch}
      />
      {editMatch && (
        <AddAssignmentDialog
          key={`${editMatch.matchType}-${editMatch.matchNumber}`}
          open
          onOpenChange={(next) => {
            if (!next) setEditMatch(null);
          }}
          members={members}
          attendingUids={effectiveAttendingUids}
          scheduled={matchSource === "practice" ? [] : candidateMatches}
          slots={assignments?.current?.slots ?? []}
          slotIds={programSlotIds}
          roles={manualRoles}
          onSave={handleSaveEditedMatch}
          editing={editMatch}
        />
      )}

      <RandomizeModal
        open={randomizeOpen}
        onOpenChange={setRandomizeOpen}
        matchSource={matchSource}
        seasonId={matchSource === "practice" ? librarySeasonId : null}
        difficulty={matchSource === "practice" ? libraryDifficulty : null}
        matches={candidateMatches}
        attendingMembers={attendingMembers}
        onGenerated={handleGenerated}
      />
    </div>
  );
}
