"use client";

import { useState } from "react";
import { AnalyticsDataTable, type SortState } from "@/components/analytics/data-table";
import { TeamTable, type TeamTableColumn, type TeamTableSort } from "@/components/analytics/team-table";
import { AnalyticsFilterProvider } from "@/lib/analytics/filter-context";
import { DEFAULT_GAME_ID, GAMES } from "@/lib/analytics/game-schema";
import type { ScoutEntry } from "@/lib/scout-entries";

const entry = (i: number): ScoutEntry => ({
  id: `entry-${i}`,
  teamId: "t",
  uid: "u1",
  source: "event",
  mode: null,
  formId: "sample",
  formVersion: 1,
  scoutName: `Scout With A Rather Long Name ${i}`,
  eventCode: "EVT1",
  matchType: "Qualification",
  matchNumber: i + 1,
  teamNumber: 1000 + i,
  values: {},
  score: { auto: i, teleop: i * 2, endgame: i, total: i * 4 },
  comments: i % 3 === 0 ? "A long comment that goes on and on about the robot, its drivetrain, and what happened in the third cycle of the match." : "",
  submittedAt: new Date(2026, 0, 1, 12, i).toISOString(),
  excluded: false,
  autoFlags: [],
  manualFlags: [],
  accuracy: null,
  sessionId: null,
  libraryMatchId: null,
});

type TeamRow = { team: number; values: number[] };
const LABELS = ["Average Autonomous Fuel Scored", "Endgame Climb Success Percentage", "Defense Rating", "Unreliability Index", "Cycle Time Median Seconds", "Supercalifragilistic Metric"];
const TEAM_COLUMNS: TeamTableColumn<TeamRow>[] = [
  { key: "team", label: "Team", width: 110, sticky: true, sortValue: (r) => r.team, render: (r) => r.team },
  ...LABELS.map((label, i): TeamTableColumn<TeamRow> => ({ key: `m${i}`, label, width: 70, align: "right", sortValue: (r) => r.values[i], render: (r) => r.values[i] })),
];
const TEAM_ROWS: TeamRow[] = Array.from({ length: 40 }, (_, i) => ({ team: 100 + i, values: LABELS.map((_l, j) => (i * 7 + j * 13) % 97) }));

export function TablesFixture() {
  const schema = GAMES[DEFAULT_GAME_ID];
  const entries = Array.from({ length: 40 }, (_, i) => entry(i));
  const [sort, setSort] = useState<SortState>({ key: "match", direction: "asc" });
  const [teamSort, setTeamSort] = useState<TeamTableSort>({ key: "team", direction: "asc" });
  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-8 px-3 pb-6 pt-4">
      <AnalyticsFilterProvider>
        <section data-testid="match-table-box" aria-label="Match table">
          <AnalyticsDataTable schema={schema} entries={entries} hideNames={false} nameMap={new Map()} autoExpandNotes={false} sort={sort} onSortChange={setSort} />
        </section>
        <section data-testid="team-table-box" aria-label="Team table">
          <TeamTable rows={TEAM_ROWS} columns={TEAM_COLUMNS} getKey={(r) => r.team} getHref={(r) => `/analytics/teams/${r.team}`} sort={teamSort} onSortChange={setTeamSort} />
        </section>
      </AnalyticsFilterProvider>
    </div>
  );
}
