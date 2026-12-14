import type { ProgramId } from "@/config/programs/types";

// T-288: everything a Test Account saves is test data, left out of every real analytics view, stat, leaderboard and achievement (owner decision 2026-12-13:
// "Mark it isTest"). The program shell records here whether the signed-in person is a Test Account in each program (`TestAccountWrites`), and the writers
// (scout entries, form entries, practice sessions) add `isTest: true` to what they save while it is on. Module state, like the personal scope: no extra read.

const testPrograms = new Set<ProgramId>();

/** Called by the program shell when the person's role in `program` is known. */
export function setTestAccountWrites(program: ProgramId, on: boolean): void {
  if (on) testPrograms.add(program);
  else testPrograms.delete(program);
}

/** Is what the signed-in person saves in `program` test data? */
export const writesAreTest = (program: ProgramId): boolean => testPrograms.has(program);

/** The field to add to a new document: `{ isTest: true }` for a Test Account, else nothing. */
export const testStamp = (program: ProgramId): { isTest?: true } => (testPrograms.has(program) ? { isTest: true } : {});

/** Saved by a Test Account (stamped `isTest: true`). */
export const isTestRecord = (record: object | null | undefined): boolean => (record as { isTest?: unknown } | null | undefined)?.isTest === true;

/** The records not saved by a Test Account. */
export function withoutTestRecords<T extends object>(records: readonly T[]): T[] {
  return records.some(isTestRecord) ? records.filter((r) => !isTestRecord(r)) : (records as T[]);
}
