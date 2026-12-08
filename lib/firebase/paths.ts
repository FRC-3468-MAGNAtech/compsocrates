// The single place a Firestore collection or document path gets its program scope.
//
// FRC returns the name untouched (`teams` stays `teams`), so existing FRC queries are exactly what they were.
// The other program gets its namespace prefix. Callers pass the program explicitly; nothing reads it from ambient state.

import { collection, doc, type Firestore } from "firebase/firestore";
import { PROGRAMS } from "@/config/programs";
import { DEFAULT_PROGRAM, type ProgramId } from "@/config/programs/types";

/** "teams" -> "teams" for the root program, the namespaced path for the other. */
export function programPath(program: ProgramId, name: string): string {
  return `${PROGRAMS[program].firestorePrefix}${name}`;
}

export function programCollection(db: Firestore, program: ProgramId, name: string) {
  return collection(db, programPath(program, name));
}

export function programDoc(db: Firestore, program: ProgramId, name: string, ...ids: string[]) {
  return doc(db, programPath(program, name), ...ids);
}

/**
 * T-050: the ONE profile collection for both programs: the default program's (root) `profiles`. Every program's pages read and write a person's
 * profile here, so a person has the same name, bio, pronouns, picture and visibility in every program. (The other program's own `profiles`
 * collection is no longer written; the owner's migration script copies its documents here.)
 */
export function sharedProfilesPath(): string {
  return programPath(DEFAULT_PROGRAM, "profiles");
}
