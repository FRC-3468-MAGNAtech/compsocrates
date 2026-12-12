// Award guidelines (T-109): optional interview questions a team writes for each award, kept in one additive map on the team document,
// `judgeBookGuidelines: { [awardId]: string[] }`. Nothing is shipped by default and no FIRST text is copied: a team starts with none.
// Pure (no Firebase, no React): the browser store and the server route both use it, so the limits are the same on both sides.

export const GUIDELINE_LIMITS = { questionsPerAward: 12, questionLength: 200, awardIdLength: 100 } as const;

/** The field on the team document. */
export const GUIDELINES_FIELD = "judgeBookGuidelines";

export type GuidelinesMap = Record<string, string[]>;

/** Trimmed, no blanks, no repeats (case-insensitive), each cut to the length limit, at most the per-award limit. Anything that is not a list of strings is empty. */
export function normalizeQuestions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const text = typeof item === "string" ? item.trim().slice(0, GUIDELINE_LIMITS.questionLength).trim() : "";
    const key = text.toLowerCase();
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= GUIDELINE_LIMITS.questionsPerAward) break;
  }
  return out;
}

/** The stored map to a clean one: awards with at least one question only. A value of the wrong shape is skipped, never an error. */
export function normalizeGuidelines(raw: unknown): GuidelinesMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: GuidelinesMap = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const id = key.trim();
    if (!id || id.length > GUIDELINE_LIMITS.awardIdLength) continue;
    const questions = normalizeQuestions(value);
    if (questions.length > 0) out[id] = questions;
  }
  return out;
}

/** The questions of one award (empty when it has none). */
export function guidelinesFor(map: GuidelinesMap, awardId: string): string[] {
  return map[awardId] ?? [];
}

/**
 * The map to write after one award's questions change. Other awards' stored values are carried through exactly as stored (an id the list no longer has, or a
 * value this code does not understand, is never dropped); an award left with no question is removed from the map.
 */
export function setAwardQuestions(raw: unknown, awardId: string, questions: unknown): Record<string, unknown> {
  const base: Record<string, unknown> = raw && typeof raw === "object" && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {};
  const clean = normalizeQuestions(questions);
  if (clean.length === 0) delete base[awardId];
  else base[awardId] = clean;
  return base;
}

/** The editor's text box (one question per line) to a list, and back. */
export const questionsFromText = (text: string): string[] => normalizeQuestions(text.split(/\r?\n/));
export const questionsToText = (questions: readonly string[]): string => questions.join("\n");

/** A request for a change that is over a limit is refused (400) rather than cut, so a person is never told "saved" for text that was dropped. */
export function questionsProblem(value: unknown): string | null {
  if (!Array.isArray(value)) return "The questions must be a list.";
  if (value.some((item) => typeof item !== "string")) return "Each question must be text.";
  const filled = (value as string[]).map((item) => item.trim()).filter(Boolean);
  if (filled.length > GUIDELINE_LIMITS.questionsPerAward) return `An award can have at most ${GUIDELINE_LIMITS.questionsPerAward} questions.`;
  if (filled.some((item) => item.length > GUIDELINE_LIMITS.questionLength)) return `A question can be at most ${GUIDELINE_LIMITS.questionLength} characters.`;
  return null;
}
