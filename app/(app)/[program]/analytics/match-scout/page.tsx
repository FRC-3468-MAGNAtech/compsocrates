"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "@/components/program/link";
import { useSearchParams } from "next/navigation";
import { CalendarX2, Download, RefreshCw, Upload } from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AnalyticsToolbar } from "@/components/analytics/toolbar";
import { AnalyticsDataTable, type SortState } from "@/components/analytics/data-table";
import { ConfigModal } from "@/components/analytics/config-modal";
import { EntryEditDialog } from "@/components/admin/entry-edit-dialog";
import { ImportCsvDialog } from "@/components/analytics/import-csv-dialog";
import { useAuth } from "@/lib/auth";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { buildGameSchema, withEventColumn, withPracticeColumns } from "@/lib/analytics/game-schema";
import { useActiveForm, useForms } from "@/lib/forms/forms-context";
import { entriesToCsv } from "@/lib/analytics/csv";
import { currentEventName } from "@/lib/events/event-names";
import { recomputeAfterSave, recomputeForEvent } from "@/lib/analytics/recompute";
import { confirmHeavyRead } from "@/components/admin/heavy-read-gate";
import { canRecalculateAccuracy } from "@/lib/analytics/recompute-policy";
import { canImportCsv } from "@/lib/analytics/csv-import";
import { useProgramData } from "@/lib/program/data";
import { useAnalyticsData, useAnalyticsEntries, useSingleEvent } from "@/lib/analytics/data-context";
import { useAnalyticsFilters, useSingleEventMode } from "@/lib/analytics/filter-context";
import { setSessionExcluded } from "@/lib/scout-stats/actions";
import { sortTableRows } from "@/lib/analytics/table-sort";
import { downloadTextFile } from "@/lib/download";
import { deleteEntry, updateEntry, type ManualFlagReason, type ScoutEntry } from "@/lib/scout-entries";

export default function MatchScoutAnalyticsPage() {
  const { user, profile } = useAuth();
  const teamId = profile?.teamId ?? null;
  const searchParams = useSearchParams();
  // Edits and deletes are written to the active program's own collection; CSV import and the accuracy recompute exist only where they are connected.
  const program = useProgram();
  const { features } = useProgramConfig().connection;
  const ownEntryStore = useProgramData() != null;

  // Game / Event / Practice now come from the shared filter bar (P10). Import
  // and Recalculate act on a single event, so this page asks the bar's Event
  // control to be a single select while it's mounted.
  // The table works across events too, so this page's Event control also offers All events (Import and Recalculate stay one-event actions).
  useSingleEventMode(true, false, true);
  const { filters } = useAnalyticsFilters();
  const data = useAnalyticsData();
  const practiceMode = filters.practice;
  const { code: pickedCode, event: singleEvent } = useSingleEvent();
  const allEvents = !practiceMode && filters.events.kind === "all";
  const eventCode = allEvents ? null : pickedCode;
  const eventSeason = singleEvent?.season ?? data.season;
  const sessionsById = data.sessionsById;

  // Real-event data is pinned to the one chosen event; practice data spans events, as the filter says.
  const pinnedFilters = useMemo(
    () => (practiceMode || allEvents ? filters : { ...filters, events: { kind: "custom" as const, codes: eventCode ? [eventCode] : [] } }),
    [practiceMode, allEvents, filters, eventCode]
  );
  // This is the *raw* table: no accuracy filter, and excluded entries stay visible (the Config modal toggles them).
  const { scope: sourceEntries, loaded } = useAnalyticsEntries(pinnedFilters, { applyAccuracy: false, includeExcluded: true });

  // A Team Profile "open the raw entry" link arrives as ?match=Q12&team=254 — start with that search.
  const [search, setSearch] = useState(() => [searchParams.get("match"), searchParams.get("team"), searchParams.get("scout")].filter(Boolean).join(" "));
  const [autoExpand, setAutoExpand] = useState(false);
  const [hideNames, setHideNames] = useState(false);
  const [sort, setSort] = useState<SortState>({ key: "match", direction: "asc" });
  const [configEntryId, setConfigEntryId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ScoutEntry | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [recalcError, setRecalcError] = useState<string | null>(null);

  // P21: the table is derived from the form(s) the visible entries were scouted with; importing writes with the season's active form.
  const forms = useForms();
  const { form: importForm } = useActiveForm(filters.gameId);
  const schema = useMemo(() => {
    const base = buildGameSchema(data.schema);
    const withEvent = allEvents && !practiceMode ? withEventColumn(base) : base;
    return practiceMode ? withPracticeColumns(base) : withEvent;
  }, [data.schema, practiceMode, allEvents]);
  const importSchema = useMemo(() => buildGameSchema(importForm), [importForm]);

  const nameMap = useMemo(() => {
    const map = new Map<string, string>();
    let i = 1;
    for (const e of sourceEntries) {
      if (!map.has(e.scoutName)) {
        map.set(e.scoutName, `Scout ${i}`);
        i++;
      }
    }
    return map;
  }, [sourceEntries]);

  const resolveDisplayName = useCallback(
    (scoutName: string) => (hideNames ? nameMap.get(scoutName) ?? scoutName : scoutName),
    [hideNames, nameMap]
  );

  // A match scout entry stores no alliance: it is the alliance whose teams include the robot in the match library (null when the library lacks the match)
  const allianceOfEntry = useMemo(() => {
    const byMatch = new Map(data.libraryMatches.map((m) => [`${m.eventCode}|${m.matchType}|${m.matchNumber}`, m]));
    return (e: ScoutEntry): "red" | "blue" | null => {
      if (e.alliance) return e.alliance;
      const m = byMatch.get(`${e.eventCode}|${e.matchType}|${e.matchNumber}`);
      return m?.alliances.red.teams.includes(e.teamNumber) ? "red" : m?.alliances.blue.teams.includes(e.teamNumber) ? "blue" : null;
    };
  }, [data.libraryMatches]);

  const visibleEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matchCol = schema.columns.find((c) => c.key === "match")!;
    const filtered = q
      ? sourceEntries.filter((e) => {
          const haystack = [matchCol.getValue(e), e.teamNumber, resolveDisplayName(e.scoutName), e.comments]
            .join(" ")
            .toLowerCase();
          return haystack.includes(q);
        })
      : sourceEntries;

    const col = schema.columns.find((c) => c.key === sort.key);
    if (!col) return filtered;
    // T-352: ties (for example the same accuracy) are ordered by match, alliance and scout name
    return sortTableRows(filtered, col, sort.direction, { allianceOf: allianceOfEntry, nameOf: (e) => resolveDisplayName(e.scoutName) });
  }, [sourceEntries, search, sort, schema, resolveDisplayName, allianceOfEntry]);

  const [editEntryId, setEditEntryId] = useState<string | null>(null);
  const editEntry = editEntryId ? (sourceEntries.find((e) => e.id === editEntryId) ?? null) : null;
  const configEntry = configEntryId ? sourceEntries.find((e) => e.id === configEntryId) ?? null : null;
  const configSession = practiceMode && configEntry?.sessionId ? sessionsById.get(configEntry.sessionId) ?? null : null;

  const handleExport = () => {
    const csv = entriesToCsv(schema, visibleEntries, resolveDisplayName, { eventName: currentEventName, includeEvent: true });
    const filename = practiceMode ? "match-scout-practice.csv" : allEvents ? "match-scout-all-events.csv" : `match-scout-${eventCode ?? "export"}.csv`;
    downloadTextFile(filename, csv, "text/csv;charset=utf-8");
  };

  const handleRecalculate = async () => {
    if (!eventCode || !teamId) return;
    if (!(await confirmHeavyRead("accuracy-recompute", program, teamId))) return;
    setRecalculating(true);
    setRecalcError(null);
    try {
      await recomputeForEvent(teamId, eventCode, eventSeason, forms.currentResolver, program);
    } catch (err) {
      // an explicit admin action says what went wrong (a save never does)
      setRecalcError(`Could not recalculate accuracy: ${err instanceof Error && err.message ? err.message : "something went wrong."}`);
    } finally {
      setRecalculating(false);
    }
  };

  const withEntry = (id: string, patch: (entry: ScoutEntry) => Partial<ScoutEntry>) => {
    const entry = sourceEntries.find((e) => e.id === id);
    if (!entry) return;
    void updateEntry(id, patch(entry), {}, program);
  };

  const handleDismissAutoFlags = (id: string) =>
    withEntry(id, (e) => ({ autoFlags: e.autoFlags.map((f) => ({ ...f, dismissed: true })) }));

  const handleAddManualFlag = (id: string, reason: ManualFlagReason, note?: string) =>
    withEntry(id, (e) => ({
      manualFlags: [...e.manualFlags, { id: `mf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, reason, note, addedAt: new Date().toISOString() }],
    }));

  const handleRemoveManualFlag = (id: string, flagId: string) =>
    withEntry(id, (e) => ({ manualFlags: e.manualFlags.filter((f) => f.id !== flagId) }));

  const handleToggleExclude = (id: string) => {
    if (practiceMode) {
      const entry = sourceEntries.find((e) => e.id === id);
      const session = entry?.sessionId ? sessionsById.get(entry.sessionId) : null;
      if (session && teamId && user && profile) void setSessionExcluded(teamId, user.uid, profile.name, session, !session.excluded);
      return;
    }
    withEntry(id, (e) => ({ excluded: !e.excluded }));
    if (features.accuracy && eventCode && teamId) recomputeAfterSave({ teamId, eventCode, season: eventSeason, resolveForm: forms.currentResolver, program, ownEntryStore, isAdmin: profile?.isAdmin ?? false });
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    void deleteEntry(deleteTarget.id, program);
    setDeleteTarget(null);
  };

  if (!eventCode && !practiceMode && !allEvents) {
    return (
      <GlassPanel className="flex flex-col items-center gap-3 py-12 text-center">
        <CalendarX2 className="h-8 w-8 text-[var(--muted-foreground)]" />
        <div>
          <div className="font-semibold">No event selected</div>
          <p className="text-sm text-[var(--muted-foreground)]">
            Set an active event, pick one in the Event filter above, or turn on Practice to see practice scouting data.
          </p>
        </div>
        <Link href="/event">
          <Button variant="glass" size="sm">
            Go to Active Event
          </Button>
        </Link>
      </GlassPanel>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Match Analytics</h2>
          <p className="text-sm text-[var(--muted-foreground)]">Match scouting breakdown with sticky match/team columns.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="glass" size="sm" className="gap-2" onClick={handleExport}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
          {!practiceMode && !allEvents && (
            <>
              {features.csvImport && (!ownEntryStore || canImportCsv(profile)) && (
                <Button variant="glass" size="sm" className="gap-2" onClick={() => setImportOpen(true)}>
                  <Upload className="h-4 w-4" /> Import CSV
                </Button>
              )}
              {features.accuracy && canRecalculateAccuracy({ ownEntryStore, isAdmin: profile?.isAdmin ?? false }) && (
                <Button size="sm" className="gap-2" onClick={handleRecalculate} disabled={recalculating}>
                  <RefreshCw className={recalculating ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                  {recalculating ? "Recalculating…" : "Recalculate Accuracy"}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {recalcError && (
        <p role="alert" className="text-sm text-red-300">
          {recalcError}
        </p>
      )}

      <AnalyticsToolbar
        entryCount={visibleEntries.length}
        search={search}
        onSearchChange={setSearch}
        autoExpand={autoExpand}
        onAutoExpandChange={setAutoExpand}
        hideNames={hideNames}
        onHideNamesChange={setHideNames}
      />

      {practiceMode && <GlassPanel className="border-sky-400/20 bg-sky-500/5 text-sm text-sky-200">Showing practice scouting data.</GlassPanel>}

      {!loaded ? (
        <div className="glass-card h-64 animate-pulse" />
      ) : visibleEntries.length === 0 ? (
        <GlassPanel className="py-12 text-center text-sm text-[var(--muted-foreground)]">
          {practiceMode ? "No practice/live entries match these filters." : "No entries yet for this event."}
        </GlassPanel>
      ) : (
        <AnalyticsDataTable
          schema={schema}
          entries={visibleEntries}
          hideNames={hideNames}
          nameMap={nameMap}
          autoExpandNotes={autoExpand}
          sort={sort}
          onSortChange={setSort}
          onOpenConfig={(e) => setConfigEntryId(e.id)}
          onDelete={setDeleteTarget}
        />
      )}

      <ConfigModal
        entry={configEntry}
        open={!!configEntryId}
        onOpenChange={(open) => !open && setConfigEntryId(null)}
        onDismissAutoFlags={handleDismissAutoFlags}
        onAddManualFlag={handleAddManualFlag}
        onRemoveManualFlag={handleRemoveManualFlag}
        onToggleExclude={handleToggleExclude}
        sessionExcluded={practiceMode ? (configSession?.excluded ?? false) : undefined}
        onToggleSessionExclude={configEntry ? () => handleToggleExclude(configEntry.id) : undefined}
        onEdit={profile?.isAdmin ? setEditEntryId : undefined}
      />
      {profile?.isAdmin && teamId && user && (
        <EntryEditDialog
          entry={editEntry}
          open={editEntry !== null}
          onOpenChange={(open) => !open && setEditEntryId(null)}
          teamId={teamId}
          actorUid={user.uid}
          actorName={profile.name}
        />
      )}

      {features.csvImport && !practiceMode && teamId && user && eventCode && (
        <ImportCsvDialog
          open={importOpen}
          onOpenChange={setImportOpen}
          schema={importSchema}
          form={importForm}
          teamId={teamId}
          uid={user.uid}
          eventCode={eventCode}
          existingEntries={sourceEntries}
          onImported={() => {
            recomputeAfterSave({ teamId, eventCode, season: eventSeason, resolveForm: forms.currentResolver, program, ownEntryStore, isAdmin: profile?.isAdmin ?? false });
          }}
        />
      )}

      <Dialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <DialogContent>
          <DialogTitle>Delete this entry?</DialogTitle>
          <DialogDescription>
            This permanently removes the scouting record for Team {deleteTarget?.teamNumber} on this match. This can&apos;t
            be undone.
          </DialogDescription>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmDelete}>
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

