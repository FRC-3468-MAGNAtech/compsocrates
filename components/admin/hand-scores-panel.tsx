"use client";

import { useState } from "react";
import { Calculator, LibraryBig, Pencil, Trash2 } from "lucide-react";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useProgram, useProgramConfig } from "@/lib/program/context";
import { useForms } from "@/lib/forms/forms-context";
import { useAssignments } from "@/lib/assignments";
import { logAuditEvent } from "@/lib/audit-log";
import { reportFirestoreError } from "@/lib/firestore-errors";
import { formatMatch } from "@/lib/analytics/game-schema";
import { buildApiMatchLookup, recalculateMatch } from "@/lib/analytics/recompute";
import {
  handScoreKey,
  handScoreProblem,
  handScoreUse,
  removeHandScore,
  setHandScoreExcluded,
  upsertHandScore,
  type HandScore,
  type HandScoreInput,
} from "@/lib/analytics/official-scores";
import { getHandScores, saveHandScores } from "@/lib/official-scores";
import { knownTeamsFor } from "@/lib/scheduler/known-matches";
import { useLibraryAdapter } from "@/lib/library/adapter";
import { handScoreToMatch } from "@/lib/library/hand-added";
import type { EventMatch, MatchType } from "@/lib/events/types";
import { keepPlayedTypes } from "@/lib/events/match-types";

const MATCH_TYPES: { value: MatchType; label: string }[] = [
  { value: "Qualification", label: "Qualification" },
  { value: "Playoff", label: "Finals" },
  { value: "Practice", label: "Practice" },
];

const teamsOf = (text: string): number[] =>
  text
    .split(/[^\d]+/)
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
const countOf = (text: string): number | null => (text.trim() === "" ? null : /^\d+$/.test(text.trim()) ? Number(text.trim()) : -1);

type Loaded = { eventCode: string; season: number; scores: HandScore[]; api: Map<string, EventMatch> };
/** The add / edit form, as typed. Team fields left null follow the match picked (the schedule's teams, else the assignments'). */
type Draft = { matchType: MatchType; matchNumber: string; redTeams: string | null; blueTeams: string | null; redScore: string; blueScore: string; redPenalty: string; bluePenalty: string };
const EMPTY: Draft = { matchType: "Qualification", matchNumber: "", redTeams: null, blueTeams: null, redScore: "", blueScore: "", redPenalty: "", bluePenalty: "" };

/**
 * T-339 / T-341 to T-344: Admin Panel > Rescore > Hand-Entered Scores. An admin enters a match's official score by hand when the API has none, so accuracy
 * can be calculated (it counts exactly like an API score; an API score, once there, wins). Each score can be excluded (kept, not used), removed or
 * recalculated; saving, excluding and removing recalculate that match's entries at once. T-364: a match the official results do not list can be added to
 * the Match Library (under the imported event), so it can be practised and re-scouted.
 */
export function HandScoresPanel({ teamId, actorUid, actorName }: { teamId: string; actorUid: string; actorName: string }) {
  const program = useProgram();
  const forms = useForms();
  const { allianceSize } = useProgramConfig().event;
  // T-320: no Practice level for a program that plays no practice matches at events.
  const matchTypes = keepPlayedTypes(MATCH_TYPES, useProgramConfig().event, (t) => t.value);
  const [seasonId, setSeasonId] = useState(forms.defaultSeasonId);
  const [eventCode, setEventCode] = useState("");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const season = forms.seasonFor(seasonId);
  const { assignments } = useAssignments(teamId, loaded?.eventCode ?? null);
  const slots = assignments?.current?.slots ?? [];
  const library = useLibraryAdapter();

  /** T-364: adds the match to the Match Library under the imported event, from this hand-entered score (teams and official score). */
  const addToLibrary = async (key: string, s: HandScore) => {
    if (!loaded) return;
    setBusy(`lib-${key}`);
    setError(null);
    setNote(null);
    const label = formatMatch({ ...s, eventCode: loaded.eventCode });
    try {
      const result = await library.addHandScoredMatch({ teamId, uid: actorUid, name: actorName }, loaded.eventCode, handScoreToMatch(s));
      if (result.ok) setNote(result.created ? `${label} added to the Match Library.` : `${label} updated in the Match Library.`);
      else setError(result.message);
    } catch (err) {
      setError(err instanceof Error ? `Couldn't add ${label} to the Match Library: ${err.message}` : `Couldn't add ${label} to the Match Library.`);
    } finally {
      setBusy(null);
    }
  };

  const load = async () => {
    const code = eventCode.trim();
    if (!code) return;
    setLoading(true);
    setError(null);
    setNote(null);
    try {
      const [scores, api] = await Promise.all([getHandScores(teamId, code, program), buildApiMatchLookup(code, season.apiSeason, program)]);
      setLoaded({ eventCode: code, season: season.apiSeason, scores, api });
      setDraft(EMPTY);
    } catch (err) {
      const failure = reportFirestoreError("Couldn't load the hand-entered scores", err, `officialScores/${teamId}_${code.toLowerCase()}`);
      setError(`${failure.context}: ${failure.message}`);
    } finally {
      setLoading(false);
    }
  };

  // The teams a typed match starts with: the schedule's, else the ones its assignments name (T-340), else empty.
  const matchNumber = Number(draft.matchNumber);
  const validNumber = Number.isInteger(matchNumber) && matchNumber > 0;
  const apiMatch = loaded && validNumber ? loaded.api.get(handScoreKey(draft.matchType, matchNumber)) : undefined;
  const assigned = validNumber ? knownTeamsFor(slots, draft.matchType, matchNumber) : null;
  const knownRed = apiMatch && apiMatch.redTeams.length > 0 ? apiMatch.redTeams : (assigned?.red ?? []);
  const knownBlue = apiMatch && apiMatch.blueTeams.length > 0 ? apiMatch.blueTeams : (assigned?.blue ?? []);
  const redText = draft.redTeams ?? knownRed.join(", ");
  const blueText = draft.blueTeams ?? knownBlue.join(", ");
  const set = (patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setError(null);
    setNote(null);
  };

  type Change = { next: HandScore[]; action: "enter-official-score" | "exclude-official-score" | "remove-official-score"; after: unknown };
  /** Writes the new list and logs it (when `change` is given), then recalculates the match's entries (T-344). True when it all went through. */
  const commit = async (key: string, score: Pick<HandScore, "matchType" | "matchNumber">, change: Change | null, done: string): Promise<boolean> => {
    if (!loaded) return false;
    setBusy(key);
    setError(null);
    setNote(null);
    const target = { eventCode: loaded.eventCode, matchType: score.matchType, matchNumber: score.matchNumber };
    try {
      const scores = change?.next ?? loaded.scores;
      if (change) {
        await saveHandScores(teamId, loaded.eventCode, scores, program);
        setLoaded({ ...loaded, scores });
        await logAuditEvent(teamId, actorUid, actorName, change.action, target, null, change.after, program);
      }
      const { written, entries } = await recalculateMatch({ teamId, eventCode: loaded.eventCode, season: loaded.season, matchType: score.matchType, matchNumber: score.matchNumber, resolveForm: forms.currentResolver, program, handScores: scores });
      if (!change) await logAuditEvent(teamId, actorUid, actorName, "rescore-event", { ...target, season: loaded.season }, null, { entryCount: written, changedCount: written, fields: ["accuracy", "autoFlags"] }, program);
      setNote(`${done ? `${done} ` : ""}Recalculated ${entries} ${entries === 1 ? "entry" : "entries"} (${written} changed).`);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!loaded) return;
    const input: HandScoreInput = {
      matchType: draft.matchType,
      matchNumber: validNumber ? matchNumber : 0,
      redTeams: teamsOf(redText),
      blueTeams: teamsOf(blueText),
      redScore: countOf(draft.redScore) ?? -1,
      blueScore: countOf(draft.blueScore) ?? -1,
      redPenaltyPoints: countOf(draft.redPenalty),
      bluePenaltyPoints: countOf(draft.bluePenalty),
    };
    const problem = handScoreProblem(input, allianceSize);
    if (problem) {
      setError(problem);
      return;
    }
    const score: HandScore = { ...input, excluded: false, enteredBy: actorUid, enteredAt: new Date().toISOString() };
    // the latest list, so a score another admin saved meanwhile is kept
    const current = await getHandScores(teamId, loaded.eventCode, program).catch(() => loaded.scores);
    const label = formatMatch({ ...input, eventCode: loaded.eventCode });
    const ok = await commit("save", score, { next: upsertHandScore(current, score), action: "enter-official-score", after: { redScore: score.redScore, blueScore: score.blueScore, redTeams: score.redTeams, blueTeams: score.blueTeams } }, `${label} saved.`);
    if (ok) setDraft((d) => ({ ...EMPTY, matchType: d.matchType }));
  };

  const edit = (s: HandScore) =>
    setDraft({
      matchType: s.matchType,
      matchNumber: String(s.matchNumber),
      redTeams: s.redTeams.join(", "),
      blueTeams: s.blueTeams.join(", "),
      redScore: String(s.redScore),
      blueScore: String(s.blueScore),
      redPenalty: s.redPenaltyPoints === null ? "" : String(s.redPenaltyPoints),
      bluePenalty: s.bluePenaltyPoints === null ? "" : String(s.bluePenaltyPoints),
    });

  return (
    <GlassPanel className="flex flex-col gap-4">
      <p className="text-sm text-[var(--muted-foreground)]">
        Enter a match&apos;s official score by hand when it can&apos;t be loaded, so accuracy can be calculated. It counts exactly like a loaded score; once the official score loads, that one is used instead.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div>
          <Label htmlFor="hand-season">Season</Label>
          <Select value={seasonId} onValueChange={setSeasonId}>
            <SelectTrigger id="hand-season">
              <SelectValue>{season.name}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {forms.allSeasons.map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor="hand-event-code">Event code</Label>
          <Input id="hand-event-code" value={eventCode} onChange={(e) => setEventCode(e.target.value.toUpperCase())} placeholder="USWABON1" />
        </div>
      </div>
      <Button className="self-start" disabled={!eventCode.trim() || loading} onClick={() => void load()} data-testid="hand-load">
        {loading ? "Loading…" : "Load scores"}
      </Button>

      {error && (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      )}
      {note && !error && (
        <p role="status" className="text-sm text-emerald-400">
          {note}
        </p>
      )}

      {loaded && (
        <>
          <div className="flex flex-col gap-2 border-t border-[var(--glass-border)] pt-4" data-testid="hand-scores">
            <h3 className="text-sm font-semibold">Hand-entered scores for {loaded.eventCode}</h3>
            {loaded.scores.length === 0 && <p className="text-sm text-[var(--muted-foreground)]">None yet.</p>}
            {loaded.scores.map((s) => {
              const key = handScoreKey(s.matchType, s.matchNumber);
              const use = handScoreUse(s, loaded.api.get(key));
              return (
                <div key={key} className="glass-card flex flex-wrap items-center gap-2 p-2.5 text-sm" data-match={key}>
                  <Badge variant="glass" className="font-mono">
                    {formatMatch({ ...s, eventCode: loaded.eventCode })}
                  </Badge>
                  <span className="text-red-300">
                    {s.redTeams.join(", ")} · {s.redScore}
                  </span>
                  <span className="text-[var(--muted-foreground)]">vs</span>
                  <span className="text-blue-300">
                    {s.blueTeams.join(", ")} · {s.blueScore}
                  </span>
                  {use === "used" ? <Badge variant="success">Used for accuracy</Badge> : use === "excluded" ? <Badge variant="warning">Excluded</Badge> : <Badge variant="outline">Official score loaded: not used</Badge>}
                  <div className="ml-auto flex flex-wrap gap-1.5">
                    {!loaded.api.has(key) && (
                      <Button size="sm" variant="outline" className="gap-1" disabled={busy !== null} onClick={() => void addToLibrary(key, s)} data-testid="hand-add-library" title="The official results do not list this match: add it to the Match Library so it can be practised and re-scouted.">
                        <LibraryBig className="h-3.5 w-3.5" /> {busy === `lib-${key}` ? "Adding…" : "Add to Match Library"}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" className="gap-1" onClick={() => edit(s)} disabled={busy !== null}>
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() => void commit(key, s, { next: setHandScoreExcluded(loaded.scores, s.matchType, s.matchNumber, !s.excluded), action: "exclude-official-score", after: { excluded: !s.excluded } }, s.excluded ? "Used for accuracy again." : "Excluded from accuracy.")}
                    >
                      {s.excluded ? "Use for accuracy" : "Exclude"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1"
                      disabled={busy !== null}
                      onClick={() => void commit(key, s, null, "")}
                    >
                      <Calculator className="h-3.5 w-3.5" /> {busy === key ? "Working…" : "Recalculate"}
                    </Button>
                    {confirmRemove === key ? (
                      <>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busy !== null}
                          onClick={() => {
                            setConfirmRemove(null);
                            void commit(key, s, { next: removeHandScore(loaded.scores, s.matchType, s.matchNumber), action: "remove-official-score", after: { redScore: s.redScore, blueScore: s.blueScore } }, "Score removed.");
                          }}
                        >
                          Remove it
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(null)}>
                          Keep
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" className="gap-1 text-red-300" disabled={busy !== null} onClick={() => setConfirmRemove(key)}>
                        <Trash2 className="h-3.5 w-3.5" /> Remove
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-col gap-3 border-t border-[var(--glass-border)] pt-4" data-testid="hand-form">
            <h3 className="text-sm font-semibold">Add or change a score</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="hand-match-type">Match type</Label>
                <Select value={draft.matchType} onValueChange={(v) => set({ matchType: v as MatchType })}>
                  <SelectTrigger id="hand-match-type">
                    <SelectValue>{MATCH_TYPES.find((t) => t.value === draft.matchType)?.label}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {matchTypes.map((t) => (
                      <SelectItem key={t.value} value={t.value}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor="hand-match-number">Match number</Label>
                <Input id="hand-match-number" inputMode="numeric" value={draft.matchNumber} onChange={(e) => set({ matchNumber: e.target.value.replace(/[^\d]/g, "") })} placeholder="e.g. 12" />
              </div>
            </div>
            {apiMatch && apiMatch.redScore !== null && apiMatch.blueScore !== null && (
              <p className="text-xs text-amber-300">This match&apos;s official score is loaded ({apiMatch.redScore} to {apiMatch.blueScore}); a hand-entered score would not be used.</p>
            )}
            {(["red", "blue"] as const).map((side) => (
              <div key={side} className={side === "red" ? "grid grid-cols-1 gap-3 rounded-2xl border border-red-400/40 bg-red-500/10 p-2.5 sm:grid-cols-3" : "grid grid-cols-1 gap-3 rounded-2xl border border-blue-400/40 bg-blue-500/10 p-2.5 sm:grid-cols-3"}>
                <div>
                  <Label htmlFor={`hand-${side}-teams`} className="text-xs">
                    {side === "red" ? "Red" : "Blue"} teams
                  </Label>
                  <Input
                    id={`hand-${side}-teams`}
                    inputMode="numeric"
                    value={side === "red" ? redText : blueText}
                    onChange={(e) => set(side === "red" ? { redTeams: e.target.value } : { blueTeams: e.target.value })}
                    placeholder={allianceSize === 2 ? "e.g. 1234, 5678" : "e.g. 1234, 5678, 910"}
                  />
                </div>
                <div>
                  <Label htmlFor={`hand-${side}-score`} className="text-xs">
                    Score
                  </Label>
                  <Input id={`hand-${side}-score`} inputMode="numeric" value={side === "red" ? draft.redScore : draft.blueScore} onChange={(e) => set(side === "red" ? { redScore: e.target.value } : { blueScore: e.target.value })} />
                </div>
                <div>
                  <Label htmlFor={`hand-${side}-penalty`} className="text-xs">
                    Penalty points (optional)
                  </Label>
                  <Input id={`hand-${side}-penalty`} inputMode="numeric" value={side === "red" ? draft.redPenalty : draft.bluePenalty} onChange={(e) => set(side === "red" ? { redPenalty: e.target.value } : { bluePenalty: e.target.value })} />
                </div>
              </div>
            ))}
            <p className="text-xs text-[var(--muted-foreground)]">Penalty points: the foul points the alliance was awarded, already inside its score. Leave empty if unknown.</p>
            <Button className="self-start" disabled={busy !== null} onClick={() => void save()} data-testid="hand-save">
              {busy === "save" ? "Saving…" : "Save score"}
            </Button>
          </div>
        </>
      )}
    </GlassPanel>
  );
}
