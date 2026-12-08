"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Input } from "@/components/ui/input";
import { personName } from "@/lib/people/display-name";
import type { RecapAward, RecapConfig } from "@/lib/recap/awards";
import { blankAward, draftFromConfig, draftProblems, draftToPayload, eventChoices, togglePerson, type AwardDraft, type RecapDraft } from "@/lib/recap/awards-draft";

// T-113: the team's awards page. Everyone on the team reads the list (every award with its event and who it is credited to, banquet awards included); a Judge Book editor also sees the editor
// below it. A banquet award has no event and never shows in a recap screen. Plain props, so it renders without Firebase.

export type AwardsViewProps = {
  config: RecapConfig;
  canEdit: boolean;
  /** Every event the app knows, by canonical key. */
  events: readonly { key: string; name: string }[];
  eventName: (key: string) => string;
  members: readonly { uid: string; name: string }[];
  /** The Judge Book's awards (flat, labelled with their group). */
  judgeAwards: readonly { id: string; label: string }[];
  /** Saves the whole list from the version the editor started with; rejects with a message for the person. */
  onSave: (payload: { awards: RecapAward[]; recapDates: Record<string, string> }) => Promise<void>;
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

function AwardsEditor({ config, events, eventName, members, judgeAwards, onSave, onReload }: AwardsViewProps) {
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
  const patchDate = (i: number, patch: { eventKey?: string; date?: string }) => edit((d) => ({ ...d, dates: d.dates.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));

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

      <h2 className="text-lg font-semibold">Recap dates</h2>
      <p className="text-sm text-[var(--muted-foreground)]">There is one recap per game. By default it opens when that season&apos;s Championship ends. Set a day on one of the game&apos;s events to open it earlier or later for the whole team (with several, the latest day wins).</p>
      {draft.dates.map((d, i) => (
        <div key={i} data-testid={`recap-date-${i}`} className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
            Event
            <select className={field} value={d.eventKey} aria-label="Recap date event" onChange={(e) => patchDate(i, { eventKey: e.target.value })}>
              <option value="">Pick an event</option>
              {choices.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Opens on
            <input type="date" className={field} value={d.date} aria-label="Recap opens on" onChange={(e) => patchDate(i, { date: e.target.value })} />
          </label>
          <Button type="button" variant="ghost" size="sm" aria-label="Remove this recap date" onClick={() => edit((x) => ({ ...x, dates: x.dates.filter((_, j) => j !== i) }))}>
            <Trash2 className="h-4 w-4" aria-hidden />
          </Button>
        </div>
      ))}
      <div>
        <Button type="button" variant="glass" onClick={() => edit((x) => ({ ...x, dates: [...x.dates, { eventKey: "", date: "" }] }))}>
          <Plus className="h-4 w-4" aria-hidden /> Add a recap date
        </Button>
      </div>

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
