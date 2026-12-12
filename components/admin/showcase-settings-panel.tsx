"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Input } from "@/components/ui/input";
import { ShowcaseWinnerBlock } from "@/components/admin/showcase-winner-block";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ApiError, authedApi } from "@/lib/api-client";
import {
  EMPTY_SHOWCASE_SETTINGS,
  SHOWCASE_INPUTS,
  SHOWCASE_INPUT_LABELS,
  SHOWCASE_LIMITS,
  SHOWCASE_ROLE_CHOICES,
  parseShowcaseSettings,
  validateShowcaseInput,
  type ShowcaseInput,
  type ShowcaseSettings,
} from "@/lib/achievements/showcase";
import { bestScoutSeasonNote } from "@/lib/achievements/showcase-season";
import { useBestScoutSeason } from "@/lib/achievements/use-achievements";
import { useAuth } from "@/lib/auth";
import { useForms } from "@/lib/forms/forms-context";
import { useProgram } from "@/lib/program/context";
import type { RoleId } from "@/lib/roles";
import { useTeamMembers } from "@/lib/team-members";

/** The part of the settings an admin edits (the rest is the stored version and who saved it). */
type Draft = Pick<ShowcaseSettings, "eligibleRoles" | "includeUids" | "excludeUids" | "weights" | "minSessions" | "recommenderRoles" | "recommenderUids" | "recommendationBonus" | "relatedGames">;
const toDraft = (s: ShowcaseSettings): Draft => ({
  eligibleRoles: s.eligibleRoles,
  includeUids: s.includeUids,
  excludeUids: s.excludeUids,
  weights: s.weights,
  minSessions: s.minSessions,
  recommenderRoles: s.recommenderRoles,
  recommenderUids: s.recommenderUids,
  recommendationBonus: s.recommendationBonus,
  relatedGames: s.relatedGames,
});
const sameDraft = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Admin Panel > Achievements > Best Scout (T-046): who can be ranked, how the standing is worked out, and how many practice sessions a scout needs first. Saved through
 * the server route with the version this page started from; a clash with another admin becomes a message and "Load latest". Both programs use this one panel.
 */
export function ShowcaseSettingsPanel() {
  const program = useProgram();
  const { profile } = useAuth();
  const { members } = useTeamMembers(profile?.teamId || null);
  // T-234: the season Best Scout ranks, and the older games an admin may mark as related (practice on them counts from the season's start).
  const season = useBestScoutSeason();
  const { allSeasons } = useForms();
  const olderGames = useMemo(() => allSeasons.filter((g) => g.id !== season.seasonId), [allSeasons, season.seasonId]);
  const [saved, setSaved] = useState<ShowcaseSettings | null>(null);
  const [draft, setDraft] = useState<Draft>(toDraft(EMPTY_SHOWCASE_SETTINGS));
  const [minText, setMinText] = useState(String(EMPTY_SHOWCASE_SETTINGS.minSessions));
  const [bonusText, setBonusText] = useState(String(EMPTY_SHOWCASE_SETTINGS.recommendationBonus));
  const [weightText, setWeightText] = useState<Record<ShowcaseInput, string>>(() => textOfWeights(EMPTY_SHOWCASE_SETTINGS));
  const [canEdit, setCanEdit] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [nonce, setNonce] = useState(0);

  const adopt = useCallback((s: ShowcaseSettings) => {
    setSaved(s);
    setDraft(toDraft(s));
    setMinText(String(s.minSessions));
    setBonusText(String(s.recommendationBonus));
    setWeightText(textOfWeights(s));
  }, []);

  const load = useCallback(() => {
    setLoadError(null);
    setNonce((n) => n + 1);
  }, []);
  useEffect(() => {
    let cancelled = false;
    authedApi<{ settings?: unknown; canEdit?: boolean }>(`/api/achievements/showcase?program=${encodeURIComponent(program)}`)
      .then((res) => {
        if (cancelled) return;
        adopt(parseShowcaseSettings(res.settings));
        setCanEdit(res.canEdit === true);
        setConflict(false);
        setSaveError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "Couldn't load the Best Scout settings.");
      });
    return () => {
      cancelled = true;
    };
  }, [program, nonce, adopt]);

  // What the form currently says, as the route would read it.
  const candidate = useMemo(() => {
    const weights = {} as Draft["weights"];
    for (const k of SHOWCASE_INPUTS) weights[k] = weightText[k].trim() === "" ? Number.NaN : Number(weightText[k]);
    return { ...draft, weights, minSessions: minText.trim() === "" ? Number.NaN : Number(minText), recommendationBonus: bonusText.trim() === "" ? Number.NaN : Number(bonusText) };
  }, [draft, weightText, minText, bonusText]);
  const check = useMemo(() => validateShowcaseInput(candidate), [candidate]);
  const dirty = saved ? !sameDraft(candidate, toDraft(saved)) : false;
  const disabled = !canEdit || saving;
  const byUid = useMemo(() => new Map(members.map((m) => [m.uid, m])), [members]);
  const nameOf = (uid: string) => byUid.get(uid)?.name || "Former member";

  const toggleRole = (id: RoleId, on: boolean) => setDraft((d) => ({ ...d, eligibleRoles: on ? [...new Set([...d.eligibleRoles, id])] : d.eligibleRoles.filter((r) => r !== id) }));
  // A person is on at most one list: adding to one takes them off the other.
  const addTo = (list: "includeUids" | "excludeUids", uid: string) => {
    const other = list === "includeUids" ? "excludeUids" : "includeUids";
    setDraft((d) => ({ ...d, [list]: d[list].includes(uid) ? d[list] : [...d[list], uid], [other]: d[other].filter((u) => u !== uid) }));
  };
  const removeFrom = (list: "includeUids" | "excludeUids", uid: string) => setDraft((d) => ({ ...d, [list]: d[list].filter((u) => u !== uid) }));
  const toggleRecommenderRole = (id: RoleId, on: boolean) => setDraft((d) => ({ ...d, recommenderRoles: on ? [...new Set([...d.recommenderRoles, id])] : d.recommenderRoles.filter((r) => r !== id) }));
  const addRecommender = (uid: string) => setDraft((d) => ({ ...d, recommenderUids: d.recommenderUids.includes(uid) ? d.recommenderUids : [...d.recommenderUids, uid] }));
  const removeRecommender = (uid: string) => setDraft((d) => ({ ...d, recommenderUids: d.recommenderUids.filter((u) => u !== uid) }));
  const toggleRelated = (id: string, on: boolean) => setDraft((d) => ({ ...d, relatedGames: on ? [...new Set([...d.relatedGames, id])] : d.relatedGames.filter((g) => g !== id) }));

  const save = async () => {
    if (!saved || !check.ok) return;
    setSaving(true);
    setSaveError(null);
    setJustSaved(false);
    try {
      const res = await authedApi<{ settings?: unknown }>("/api/achievements/showcase", {
        method: "PUT",
        body: { program, expectedVersion: saved.version, eligibleRoles: check.eligibleRoles, includeUids: check.includeUids, excludeUids: check.excludeUids, weights: check.weights, minSessions: check.minSessions, recommenderRoles: check.recommenderRoles, recommenderUids: check.recommenderUids, recommendationBonus: check.recommendationBonus, relatedGames: check.relatedGames ?? draft.relatedGames },
      });
      adopt(parseShowcaseSettings(res.settings));
      setJustSaved(true);
    } catch (err) {
      if (err instanceof ApiError && err.code === "conflict") setConflict(true);
      else setSaveError(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setSaving(false);
    }
  };

  if (loadError) {
    return (
      <GlassPanel role="alert" data-testid="showcase-panel-error" className="flex flex-col items-start gap-3 text-sm">
        <p className="text-red-400">{loadError}</p>
        <Button variant="outline" onClick={load}>
          Try again
        </Button>
      </GlassPanel>
    );
  }
  if (!saved) return <GlassPanel className="py-8 text-center text-sm text-[var(--muted-foreground)]">Loading Best Scout settings…</GlassPanel>;

  const memberChoices = (list: "includeUids" | "excludeUids") => members.filter((m) => !draft[list].includes(m.uid));

  return (
    <GlassPanel className="flex flex-col gap-4" data-testid="showcase-panel">
      <div className="flex flex-col gap-1">
        <h2 className="text-sm font-semibold">Best Scout</h2>
        <p className="max-w-xl text-sm text-[var(--muted-foreground)]">
          Each eligible scout sees only their own rank among the ranked scouts, for the current season. Nobody sees anyone else&apos;s number. Scores are worked out from practice accuracy, sessions
          completed, and real-event accuracy and matches scouted. A scout needs the minimum practice sessions before they are ranked. Mentors can recommend scouts, which adds points to
          their score, and an admin can record each game&apos;s winner at the end of the season.
        </p>
        <p className="max-w-xl text-xs text-[var(--muted-foreground)]" data-testid="showcase-season-note">
          {bestScoutSeasonNote(season)} Best Scout resets the day after each season&apos;s Championship.
        </p>
        {!canEdit && <p className="text-xs text-[var(--muted-foreground)]">Only team admins can change these. You are seeing them as they are.</p>}
      </div>

      {olderGames.length > 0 && (
        <fieldset className="flex flex-col gap-2" disabled={disabled} data-testid="showcase-related-games">
          <legend className="mb-1 text-xs font-medium text-[var(--muted-foreground)]">Older games related to {season.name} (their practice counts, from the season&apos;s start)</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {olderGames.map((g) => (
              <label key={g.id} className="flex min-h-11 items-center gap-2 text-sm">
                <Checkbox checked={draft.relatedGames.includes(g.id)} onCheckedChange={(v) => toggleRelated(g.id, v === true)} disabled={disabled} aria-label={`${g.name} counts toward Best Scout`} data-testid={`showcase-related-${g.id}`} />
                {g.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset className="flex flex-col gap-2" disabled={disabled}>
        <legend className="mb-1 text-xs font-medium text-[var(--muted-foreground)]">Roles that can be ranked (primary role)</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {SHOWCASE_ROLE_CHOICES.map((r) => (
            <label key={r.id} className="flex min-h-11 items-center gap-2 text-sm">
              <Checkbox checked={draft.eligibleRoles.includes(r.id)} onCheckedChange={(v) => toggleRole(r.id, v === true)} disabled={disabled} aria-label={r.label} data-testid={`showcase-role-${r.id}`} />
              {r.label}
            </label>
          ))}
        </div>
      </fieldset>

      {(["includeUids", "excludeUids"] as const).map((list) => (
        <div key={list} className="flex flex-col gap-2" data-testid={`showcase-${list}`}>
          <span className="text-xs font-medium text-[var(--muted-foreground)]">{list === "includeUids" ? "Always eligible (whatever their role)" : "Never eligible (this wins over everything else)"}</span>
          <div className="flex flex-wrap gap-2">
            {draft[list].length === 0 && <span className="text-xs text-[var(--muted-foreground)]">Nobody.</span>}
            {draft[list].map((uid) => (
              <span key={uid} className="glass-pill inline-flex min-h-9 items-center gap-1.5 px-3 text-xs">
                {nameOf(uid)}
                <button type="button" className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-40" aria-label={`Remove ${nameOf(uid)}`} disabled={disabled} onClick={() => removeFrom(list, uid)}>
                  <X className="h-3.5 w-3.5" aria-hidden />
                </button>
              </span>
            ))}
          </div>
          <Select key={`${list}-${draft[list].length}`} onValueChange={(uid) => addTo(list, uid)} disabled={disabled || draft[list].length >= SHOWCASE_LIMITS.listMax}>
            <SelectTrigger className="max-w-xs" aria-label={list === "includeUids" ? "Add a member who is always eligible" : "Add a member who is never eligible"}>
              <SelectValue placeholder="Add a member…" />
            </SelectTrigger>
            <SelectContent>
              {memberChoices(list).map((m) => (
                <SelectItem key={m.uid} value={m.uid}>
                  {m.name || m.email}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ))}

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-[var(--muted-foreground)]">How much each part counts (0 to {SHOWCASE_LIMITS.weightMax}; at least one above 0)</span>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {SHOWCASE_INPUTS.map((k) => (
            <label key={k} className="flex flex-col gap-1 text-xs text-[var(--muted-foreground)]">
              {SHOWCASE_INPUT_LABELS[k]}
              <Input inputMode="numeric" value={weightText[k]} disabled={disabled} onChange={(e) => setWeightText((w) => ({ ...w, [k]: e.target.value }))} data-testid={`showcase-weight-${k}`} />
            </label>
          ))}
        </div>
      </div>

      <label className="flex max-w-xs flex-col gap-1 text-xs text-[var(--muted-foreground)]">
        Practice sessions needed before a scout is ranked (0 to {SHOWCASE_LIMITS.minSessionsMax})
        <Input inputMode="numeric" value={minText} disabled={disabled} onChange={(e) => setMinText(e.target.value)} data-testid="showcase-min-sessions" />
      </label>

      <fieldset className="flex flex-col gap-2" disabled={disabled}>
        <legend className="mb-1 text-xs font-medium text-[var(--muted-foreground)]">Roles that can recommend a scout (primary role)</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {SHOWCASE_ROLE_CHOICES.map((r) => (
            <label key={r.id} className="flex min-h-11 items-center gap-2 text-sm">
              <Checkbox checked={draft.recommenderRoles.includes(r.id)} onCheckedChange={(v) => toggleRecommenderRole(r.id, v === true)} disabled={disabled} aria-label={`${r.label} can recommend`} data-testid={`showcase-recommender-role-${r.id}`} />
              {r.label}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-2" data-testid="showcase-recommenderUids">
        <span className="text-xs font-medium text-[var(--muted-foreground)]">Members who can recommend (whatever their role)</span>
        <div className="flex flex-wrap gap-2">
          {draft.recommenderUids.length === 0 && <span className="text-xs text-[var(--muted-foreground)]">Nobody named.</span>}
          {draft.recommenderUids.map((uid) => (
            <span key={uid} className="glass-pill inline-flex min-h-9 items-center gap-1.5 px-3 text-xs">
              {nameOf(uid)}
              <button type="button" className="inline-flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-40" aria-label={`Remove ${nameOf(uid)}`} disabled={disabled} onClick={() => removeRecommender(uid)}>
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </span>
          ))}
        </div>
        <Select key={`recommenders-${draft.recommenderUids.length}`} onValueChange={addRecommender} disabled={disabled || draft.recommenderUids.length >= SHOWCASE_LIMITS.listMax}>
          <SelectTrigger className="max-w-xs" aria-label="Add a member who can recommend">
            <SelectValue placeholder="Add a member…" />
          </SelectTrigger>
          <SelectContent>
            {members
              .filter((m) => !draft.recommenderUids.includes(m.uid))
              .map((m) => (
                <SelectItem key={m.uid} value={m.uid}>
                  {m.name || m.email}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>

      <label className="flex max-w-xs flex-col gap-1 text-xs text-[var(--muted-foreground)]">
        Points a recommended scout adds to their score (0 to {SHOWCASE_LIMITS.bonusMax}; a score is out of 100, once however many people recommend them)
        <Input inputMode="numeric" value={bonusText} disabled={disabled} onChange={(e) => setBonusText(e.target.value)} data-testid="showcase-bonus" />
      </label>

      {!check.ok && dirty && (
        <p role="alert" className="text-sm text-red-400" data-testid="showcase-invalid">
          {check.error}
        </p>
      )}
      {conflict && (
        <div role="alert" data-testid="showcase-conflict" className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3 text-sm">
          <span>Someone else saved changes while you were editing. Your edits were not saved.</span>
          <Button variant="outline" className="min-h-11" onClick={load}>
            Load latest
          </Button>
        </div>
      )}
      {saveError && (
        <p role="alert" className="text-sm text-red-400" data-testid="showcase-save-error">
          {saveError}
        </p>
      )}
      {justSaved && !dirty && (
        <p role="status" className="text-sm text-emerald-400" data-testid="showcase-saved">
          Saved.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={!dirty || disabled || !check.ok} onClick={() => void save()} data-testid="showcase-save">
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button variant="ghost" className="min-h-11" disabled={!dirty || saving} onClick={() => adopt(saved)}>
          Discard changes
        </Button>
      </div>

      {canEdit && <ShowcaseWinnerBlock settings={saved} teamId={profile?.teamId || null} />}
    </GlassPanel>
  );
}

function textOfWeights(s: ShowcaseSettings): Record<ShowcaseInput, string> {
  const out = {} as Record<ShowcaseInput, string>;
  for (const k of SHOWCASE_INPUTS) out[k] = String(s.weights[k]);
  return out;
}
