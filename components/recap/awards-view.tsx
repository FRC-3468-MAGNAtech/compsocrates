"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Input } from "@/components/ui/input";
import { personName } from "@/lib/people/display-name";
import type { RecapConfig } from "@/lib/recap/awards";
import { blankAward, draftFromConfig, draftProblems, draftToPayload, eventChoices, toggleGame, togglePerson, type AwardDraft, type RecapDraft, type RecapPayload, type SeasonDraft } from "@/lib/recap/awards-draft";

// T-113: the team's awards page. Everyone on the team reads the list (every award with its event and who it is credited to, banquet awards included); a Judge Book editor also sees the editor
// below it. A banquet award has no event and never shows in a recap screen. Plain props, so it renders without Firebase.

export type AwardsViewProps = {
  config: RecapConfig;
  canEdit: boolean;
  /** Every event the app knows, by canonical key. */
  events: readonly { key: string; name: string }[];
  eventName: (key: string) => string;
  members: readonly { uid: string; name: string }[];
  /** The program's games, newest first, with the Championship end day the app knows (`YYYY-MM-DD`) or null. */
  games: readonly { id: string; name: string; championshipEnd: string | null }[];
  /** The Judge Book's awards (flat, labelled with their group). */
  judgeAwards: readonly { id: string; label: string }[];
  /** Saves the whole list from the version the editor started with; rejects with a message for the person. */
  onSave: (payload: RecapPayload) => Promise<void>;
  /** Re-read the team's list (after a conflict). */
  onReload: () => void;
};

const field = "h-11 w-full rounded-2xl border border-[var(--glass-border)] bg-white/5 px-3 text-base text-[var(--foreground)] outline-none";

export function AwardsView(props: AwardsViewProps) {
  const { config, canEdit, members, judgeAwards } = props;
  const judgeLabel = (id: string) => judgeAwards.find((a) => a.id === id)?.label ?? "a Judge Book award";
  return (
    <div className="flex flex-col gap-6">
      {config.awards.length === 0 ? (
        <GlassPanel data-testid="awards-empty" className="py-8 text-center text-sm text-[var(--muted-foreground)]">
          No awards recorded yet.{canEdit ? " Add the first one below." : ""}
        </GlassPanel>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="awards-list">
          {config.awards.map((a) => (
            <li key={a.id} data-testid={`award-${a.id}`} className="glass-card flex flex-col gap-1 p-4">
              <span className="font-medium">{a.title}</span>
              <span className="text-xs text-[var(--muted-foreground)]">{a.eventKey ? props.eventName(a.eventKey) : "Banquet (no event)"}</span>
              <span className="text-sm">
                {a.people.length > 0
                  ? a.people.map((uid) => personName(uid, members)).join(", ")
                  : a.judgeAwardId
                    ? `Credited from the Judge Book cards filed under ${judgeLabel(a.judgeAwardId)}.`
                    : "No one named yet."}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canEdit ? <AwardsEditor key={config.version} {...props} /> : null}
    </div>
  );
}

function AwardsEditor({ config, events, eventName, members, games, judgeAwards, onSave, onReload }: AwardsViewProps) {
  const [draft, setDraft] = useState<RecapDraft>(() => draftFromConfig(config));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error" | "conflict"; text: string } | null>(null);
  const choices = eventChoices(events, draft, eventName);
  const problems = draftProblems(draft);
  const edit = (next: (d: RecapDraft) => RecapDraft) => {
    setDraft(next);
    setMessage(null);
  };
  const patchAward = (id: string, patch: Partial<AwardDraft>) => edit((d) => ({ ...d, awards: d.awards.map((a) => (a.id === id ? { ...a, ...patch } : a)) }));
  const seasonOf = (d: RecapDraft, gameId: string): SeasonDraft => d.seasons[gameId] ?? { end: "", prescout: [] };
  const patchSeason = (gameId: string, patch: (v: SeasonDraft) => SeasonDraft) => edit((d) => ({ ...d, seasons: { ...d.seasons, [gameId]: patch(seasonOf(d, gameId)) } }));

  const save = async () => {
    if (problems.length > 0 || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      await onSave(draftToPayload(draft));
      setMessage({ kind: "ok", text: "Saved." });
    } catch (err) {
      const code = (err as { code?: string | null } | null)?.code;
      setMessage(
        code === "conflict"
          ? { kind: "conflict", text: "Someone else changed the awards while you were editing. Reload to see their changes; yours were not saved." }
          : { kind: "error", text: err instanceof Error ? err.message : "Could not save." },
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <section data-testid="awards-editor" className="flex flex-col gap-5" aria-label="Edit awards">
      <h2 className="text-lg font-semibold">Edit awards</h2>
      {draft.awards.map((a) => (
        <GlassPanel key={a.id} data-testid={`award-edit-${a.id}`} className="flex flex-col gap-3 p-4">
          <label className="flex flex-col gap-1 text-sm">
            Title
            <Input value={a.title} maxLength={80} onChange={(e) => patchAward(a.id, { title: e.target.value })} aria-label="Award title" />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Event
            <select className={field} value={a.eventKey} aria-label="Award event" onChange={(e) => patchAward(a.id, { eventKey: e.target.value, ...(e.target.value === "" ? { judgeAwardId: "" } : {}) })}>
              <option value="">No event (banquet award)</option>
              {choices.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {a.eventKey !== "" && judgeAwards.length > 0 ? (
            <label className="flex flex-col gap-1 text-sm">
              Credit from a Judge Book award
              <select className={field} value={a.judgeAwardId} aria-label="Judge Book award" onChange={(e) => patchAward(a.id, { judgeAwardId: e.target.value })}>
                <option value="">None (name the people below)</option>
                {judgeAwards.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.label}
                  </option>
                ))}
              </select>
              <span className="text-xs text-[var(--muted-foreground)]">People named below replace the ones taken from the Judge Book cards.</span>
            </label>
          ) : null}
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm">People credited</legend>
            <div className="flex flex-wrap gap-2">
              {members.map((m) => {
                const on = a.people.includes(m.uid);
                return (
                  <button
                    key={m.uid}
                    type="button"
                    aria-pressed={on}
                    onClick={() => patchAward(a.id, { people: togglePerson(a.people, m.uid) })}
                    className={`min-h-11 rounded-full px-4 text-sm ${on ? "glass-pill font-medium" : "border border-[var(--glass-border)] text-[var(--muted-foreground)]"}`}
                  >
                    {personName(m.uid, members)}
                  </button>
                );
              })}
              {a.people
                .filter((uid) => !members.some((m) => m.uid === uid))
                .map((uid) => (
                  <button key={uid} type="button" aria-pressed onClick={() => patchAward(a.id, { people: togglePerson(a.people, uid) })} className="glass-pill min-h-11 rounded-full px-4 text-sm font-medium">
                    {personName(uid, members)}
                  </button>
                ))}
            </div>
          </fieldset>
          <div>
            <Button type="button" variant="ghost" size="sm" onClick={() => edit((d) => ({ ...d, awards: d.awards.filter((x) => x.id !== a.id) }))} aria-label={`Delete ${a.title || "this award"}`}>
              <Trash2 className="h-4 w-4" aria-hidden /> Delete
            </Button>
          </div>
        </GlassPanel>
      ))}
      <div>
        <Button type="button" variant="glass" onClick={() => edit((d) => ({ ...d, awards: [...d.awards, blankAward()] }))}>
          <Plus className="h-4 w-4" aria-hidden /> Add an award
        </Button>
      </div>

      <h2 className="text-lg font-semibold">Seasons</h2>
      <p className="text-sm text-[var(--muted-foreground)]">
        There is one recap per game. It opens when the season ends: by default the day its Championship ends; set a day to end the season earlier or later for the whole team, or
        a separate day for the recap to open (after your banquet, so your awards show). Practice on an older game marked as prescouting counts in this season&apos;s recap when it
        was done during this season.
      </p>
      {games.map((g) => {
        const row = seasonOf(draft, g.id);
        const others = games.filter((o) => o.id !== g.id);
        return (
          <GlassPanel key={g.id} data-testid={`season-${g.id}`} className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <span className="font-medium">{g.name}</span>
              <label className="flex flex-col gap-1 text-sm">
                Season ends
                <input
                  type="date"
                  className={field}
                  value={row.end}
                  aria-label={`${g.name} season ends`}
                  onChange={(e) => patchSeason(g.id, (v) => ({ ...v, end: e.target.value }))}
                />
              </label>
              {/* T-253: the recap's own opening day; the season end then only bounds prescouting. */}
              <label className="flex flex-col gap-1 text-sm">
                Recap opens (optional)
                <input
                  type="date"
                  className={field}
                  value={row.opens ?? ""}
                  aria-label={`${g.name} recap opens`}
                  onChange={(e) => patchSeason(g.id, (v) => ({ ...v, opens: e.target.value }))}
                />
              </label>
            </div>
            <span className="text-xs text-[var(--muted-foreground)]">
              {row.end ? "The team's date replaces the Championship date." : g.championshipEnd ? `Championship ends ${g.championshipEnd}.` : "No Championship date known yet."}
              {row.opens ? " The recap opens on its own day; the season end only bounds prescouting." : " The recap opens when the season ends."}
            </span>
            {others.length > 0 ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm">Practice that counts as prescouting</legend>
                <div className="flex flex-wrap gap-2">
                  {others.map((o) => {
                    const on = row.prescout.includes(o.id);
                    return (
                      <button
                        key={o.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => patchSeason(g.id, (v) => ({ ...v, prescout: toggleGame(v.prescout, o.id) }))}
                        className={`min-h-11 rounded-full px-4 text-sm ${on ? "glass-pill font-medium" : "border border-[var(--glass-border)] text-[var(--muted-foreground)]"}`}
                      >
                        {o.name}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ) : null}
          </GlassPanel>
        );
      })}

      {problems.length > 0 ? (
        <ul data-testid="awards-problems" className="text-sm text-[var(--muted-foreground)]">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      ) : null}
      {message ? (
        <p role="status" data-testid="awards-message" className={message.kind === "ok" ? "text-sm" : "text-sm text-red-400"}>
          {message.text}{" "}
          {message.kind === "conflict" ? (
            <button type="button" className="underline" onClick={onReload}>
              Reload
            </button>
          ) : null}
        </p>
      ) : null}
      <div>
        <Button type="button" onClick={save} disabled={problems.length > 0 || saving} data-testid="awards-save">
          {saving ? "Saving…" : "Save"}
        </Button>
      </div>
    </section>
  );
}
