"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/input";
import { GUIDELINE_LIMITS, questionsFromText, questionsProblem, questionsToText } from "@/lib/judge-book/guidelines";
import type { WriteResult } from "@/lib/judge-book/store";

/** What a section needs to show and edit one award's questions (T-109). `onAddCard` is present only for someone who can add cards. */
export type GuidelinesProps = {
  /** The questions of every award, by award id (the team's own words; empty until the team writes some). */
  byAward: Record<string, string[]>;
  canEdit: boolean;
  onSave: (awardId: string, questions: string[]) => Promise<WriteResult>;
  onAddCard?: (awardId: string, question: string) => void;
};

/**
 * The questions a team wrote for one award, folded under the award's heading. Everyone who can open the book reads them; an editor (team admin, Team Coach, Team
 * Mentor) writes them, one question per line. Nothing is shown for an award with no questions unless the person can write some.
 */
export function AwardGuidelines({ awardId, label, guidelines }: { awardId: string; label: string; guidelines: GuidelinesProps }) {
  const questions = guidelines.byAward[awardId] ?? [];
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (questions.length === 0 && !guidelines.canEdit) return null;

  const startEdit = () => {
    setText(questionsToText(questions));
    setError(null);
    setEditing(true);
  };

  const save = async () => {
    const lines = text.split(/\r?\n/);
    const problem = questionsProblem(lines);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    setError(null);
    const result = await guidelines.onSave(awardId, questionsFromText(text));
    setSaving(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setEditing(false);
  };

  return (
    <details className="rounded-xl border border-[var(--glass-border)] px-4 py-2" data-testid={`award-guidelines-${awardId}`}>
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">
        Questions to prepare{questions.length > 0 ? ` (${questions.length})` : ""}
        <span className="sr-only"> for {label}</span>
      </summary>
      <div className="flex flex-col gap-3 pb-2">
        {questions.length === 0 && !editing && <p className="text-sm text-[var(--muted-foreground)]">No questions yet. Write the ones your team wants to practice for this award.</p>}

        {questions.length > 0 && !editing && (
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
            {questions.map((question) => (
              <li key={question}>
                <span>{question}</span>
                {guidelines.onAddCard && (
                  <Button variant="glass" className="ml-3 min-h-11" onClick={() => guidelines.onAddCard?.(awardId, question)} aria-label={`Add as a card: ${question}`}>
                    Add as a card
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}

        {editing && (
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-questions`}>One question per line</Label>
            <Textarea id={`${id}-questions`} value={text} onChange={(e) => setText(e.target.value)} disabled={saving} rows={6} aria-describedby={`${id}-hint`} />
            <p id={`${id}-hint`} className="text-xs text-[var(--muted-foreground)]">
              Up to {GUIDELINE_LIMITS.questionsPerAward} questions of {GUIDELINE_LIMITS.questionLength} characters. Blank lines and repeats are dropped. Clear the box to remove them all.
            </p>
            <div className="flex gap-2 self-end">
              <Button variant="glass" className="min-h-11" onClick={() => setEditing(false)} disabled={saving}>
                Cancel
              </Button>
              <Button className="min-h-11" onClick={() => void save()} disabled={saving}>
                {saving ? "Saving..." : "Save questions"}
              </Button>
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="text-sm text-red-400">
            {error}
          </p>
        )}

        {guidelines.canEdit && !editing && (
          <Button variant="glass" className="min-h-11 self-start" onClick={startEdit}>
            {questions.length === 0 ? "Write questions" : "Edit questions"}
          </Button>
        )}
      </div>
    </details>
  );
}
