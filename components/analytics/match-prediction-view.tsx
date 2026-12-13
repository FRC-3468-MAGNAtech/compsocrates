"use client";

import { withoutTestEntries } from "@/lib/events/app-testing";
import { useMemo, useState } from "react";
import { CalendarX2, TriangleAlert } from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Shimmer } from "@/components/ui/shimmer";
import { useAnalyticsData, useSingleEvent } from "@/lib/analytics/data-context";
import { useSingleEventMode } from "@/lib/analytics/filter-context";
import {
  CONFIDENCE_TIERS,
  DEFAULT_CONFIDENCE_TIER,
  PREDICTION_SOURCES,
  allianceObjectives,
  formHasObjectives,
  isPredictionSource,
  predictTeams,
  predictionGame,
  predictionFactsSentence,
  predictionHistory,
  predictionShapeFor,
  roleShares,
  scheduleMatches,
  teamsInSchedule,
  withRobotShares,
  type ScheduleMatch,
} from "@/lib/analytics/match-prediction";
import { useEventMatches } from "@/lib/analytics/use-event-data";
import { useProgramData } from "@/lib/program/data";
import { cn } from "@/lib/utils";
import type { ConfidenceTier, FullGamePlugin, PredictionShape, PredictionSource, TacticalPrediction } from "@/lib/games/types";

const NO_PLUGINS: readonly FullGamePlugin<string>[] = [];

/**
 * Match Prediction: auto-filled tactical projections for every team in the chosen event's schedule, from the team's scouting history. The numbers come from the
 * game plugin's `predict`; the Event is the shared filter bar's. What a robot row shows (start, role, a success percent, points) and the alliance objectives
 * line follow the program's game (`PredictionShape`); the history is the program's current game only, whatever the Game filter says.
 */
export function MatchPredictionView() {
  useSingleEventMode();
  const data = useAnalyticsData();
  const single = useSingleEvent();
  const [source, setSource] = useState<PredictionSource>("combined");
  const [tier, setTier] = useState<ConfidenceTier>(DEFAULT_CONFIDENCE_TIER);
  const programData = useProgramData();
  const gamePlugins = programData?.games.plugins ?? NO_PLUGINS;
  const defaultSeasonId = programData?.games.defaultSeasonId;
  const game = useMemo(() => predictionGame(gamePlugins, defaultSeasonId), [gamePlugins, defaultSeasonId]);
  const shape = useMemo(() => predictionShapeFor(game.id, gamePlugins), [game.id, gamePlugins]);

  const requests = useMemo(() => (single.code ? [{ code: single.code, season: single.event?.season ?? data.season }] : []), [single.code, single.event?.season, data.season]);
  const { matches: official, loading: matchesLoading, error: matchesError } = useEventMatches(requests);

  const schedule = useMemo(() => scheduleMatches(official), [official]);
  const history = useMemo(() => predictionHistory(withoutTestEntries(data.allEntries), game.id, gamePlugins), [data.allEntries, game.id, gamePlugins]);
  // T-374: each robot's share of the alliance objectives (split by what each robot put in) is part of its estimate, as on every team page
  const shares = useMemo(
    () => (formHasObjectives(data.schema, shape) ? roleShares(withoutTestEntries(data.allEntries), data.schema, data.partnersOf, source) : null),
    [data.schema, data.allEntries, data.partnersOf, shape, source]
  );
  const predictions = useMemo(() => {
    const base = predictTeams(teamsInSchedule(schedule), history.docs, source, tier, game.id, gamePlugins);
    return shares ? withRobotShares(base, shares, shape) : base;
  }, [schedule, history.docs, source, tier, game.id, gamePlugins, shares, shape]);

  const loading = !data.loaded || (single.code !== null && matchesLoading);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">Match Prediction</h2>
          <p className="max-w-2xl text-sm text-[var(--muted-foreground)]">
            Auto-filled tactical projections for every match in the selected event: {predictionFactsSentence(shape)}, from historical scouting data.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="prediction-source">Data source</Label>
            <Select value={source} onValueChange={(v) => isPredictionSource(v) && setSource(v)}>
              <SelectTrigger id="prediction-source" className="w-52">
                <SelectValue>{PREDICTION_SOURCES.find((s) => s.value === source)?.label}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {PREDICTION_SOURCES.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="prediction-confidence">Confidence</Label>
            <Select value={String(tier)} onValueChange={(v) => setTier(Number(v) as ConfidenceTier)}>
              <SelectTrigger id="prediction-confidence" className="w-28">
                <SelectValue>{tier}%</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {CONFIDENCE_TIERS.map((t) => (
                  <SelectItem key={t} value={String(t)}>
                    {t}%
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {history.skipped > 0 && (
        <p className="text-xs text-[var(--muted-foreground)]">
          {history.skipped} {history.skipped === 1 ? "entry" : "entries"} from other games {history.skipped === 1 ? "is" : "are"} not used: predictions are built for {game.label} only.
        </p>
      )}

      {matchesError && !loading && (
        <GlassPanel className="flex items-start gap-3 py-4 text-sm" role="alert">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden />
          <span>Unable to load the match schedule for this event right now. Try again in a moment.</span>
        </GlassPanel>
      )}

      {loading ? (
        <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading match schedule">
          <Shimmer className="h-40" />
          <Shimmer className="h-40" />
        </div>
      ) : single.code === null ? (
        <GlassPanel className="flex flex-col items-center gap-3 py-12 text-center">
          <CalendarX2 className="h-8 w-8 text-[var(--muted-foreground)]" aria-hidden />
          <div>
            <div className="font-semibold">No event selected</div>
            <p className="text-sm text-[var(--muted-foreground)]">Set an active event or pick one in the Event filter above.</p>
          </div>
        </GlassPanel>
      ) : schedule.length === 0 ? (
        <GlassPanel className="py-12 text-center text-sm text-[var(--muted-foreground)]">No matches found for this event yet.</GlassPanel>
      ) : (
        <ul className="flex flex-col gap-4">
          {schedule.map((match) => (
            <MatchCard key={match.key} match={match} predictions={predictions} shape={shape} shared={shares !== null} />
          ))}
        </ul>
      )}
    </div>
  );
}

function MatchCard({ match, predictions, shape, shared }: { match: ScheduleMatch; predictions: ReadonlyMap<string, TacticalPrediction>; shape: PredictionShape; shared: boolean }) {
  return (
    <li>
      <GlassPanel className="p-4">
        <h3 className="mb-3 text-base font-semibold">{match.title}</h3>
        <div className="grid gap-4 md:grid-cols-2">
          <Alliance label="Red Alliance" tone="red" teams={match.red} predictions={predictions} shape={shape} shared={shared} />
          <Alliance label="Blue Alliance" tone="blue" teams={match.blue} predictions={predictions} shape={shape} shared={shared} />
        </div>
      </GlassPanel>
    </li>
  );
}

function Alliance({ label, tone, teams, predictions, shape, shared }: { label: string; tone: "red" | "blue"; teams: string[]; predictions: ReadonlyMap<string, TacticalPrediction>; shape: PredictionShape; shared: boolean }) {
  const objectives = allianceObjectives(teams, predictions, shape, shared ? "sum" : "mean");
  return (
    <div>
      <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide">
        <span aria-hidden className={cn("h-2.5 w-2.5 rounded-full", tone === "red" ? "bg-red-400" : "bg-blue-400")} />
        {label}
      </p>
      <ul className="flex flex-col gap-2">
        {teams.map((team) => (
          <PredictionRow key={team} team={team} prediction={predictions.get(team)} shape={shape} />
        ))}
      </ul>
      {objectives.length > 0 && (
        <div className="mt-2 rounded-2xl border border-dashed border-[var(--glass-border)] p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">Alliance objectives</p>
          <dl className="mt-1 grid grid-cols-2 gap-2 text-sm">
            {objectives.map((o) => (
              <Fact key={o.id} label={o.label} value={o.points === null ? "No data yet" : `${o.points} pts`} />
            ))}
          </dl>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {shared
              ? "The robots' shares added up: each robot's average share (the alliance's total split by what each robot put in) is already in its Est. points."
              : "Scored by the alliance, so shown here and not inside a robot's estimate: the mean over the matches where each was recorded."}
          </p>
        </div>
      )}
    </div>
  );
}

function PredictionRow({ team, prediction, shape }: { team: string; prediction?: TacticalPrediction; shape: PredictionShape }) {
  const samples = prediction?.sampleSize ?? 0;
  return (
    <li className="rounded-2xl border border-[var(--glass-border)] p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold tabular-nums">Team {team}</p>
        <p className="text-xs text-[var(--muted-foreground)]">
          {samples} {samples === 1 ? "match" : "matches"}
        </p>
      </div>
      {prediction && samples > 0 ? (
        <dl className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          {shape.startingPosition && <Fact label="Start" value={prediction.startingPosition} />}
          {shape.role && <Fact label="Role" value={prediction.role} />}
          {shape.successLabel !== null && <Fact label={shape.successLabel} value={`${prediction.climbProbability}%`} />}
          <Fact label="Est. points" value={String(prediction.estimatedPoints)} emphasized />
        </dl>
      ) : (
        <p className="mt-2 text-sm text-[var(--muted-foreground)]">No historical data yet.</p>
      )}
    </li>
  );
}

function Fact({ label, value, emphasized }: { label: string; value: string; emphasized?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-[var(--muted-foreground)]">{label}</dt>
      <dd className={emphasized ? "font-semibold tabular-nums" : "font-medium"}>{value}</dd>
    </div>
  );
}
