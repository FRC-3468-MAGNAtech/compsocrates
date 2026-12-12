import type { EntryInput } from "@/lib/platform-changelog/model";
import { v224EntryInput } from "@/lib/platform-changelog/v2-2-4-entry";

// The "Start from the v2.2.4 template" draft. It FILLS THE EDITOR FORM; nothing is saved until the owner presses Save. Only the newest version has a template
// (T-325: earlier versions are published); its wording lives in `v2-2-4-entry.ts`. The v2.1.0 notes stay in `v2-entry.ts` for the seed script.

/** The "Start from the v2.2.4 template" draft (`v2-2-4-entry.ts`), dated `todayIso`. */
export const v224Template = (todayIso: string): EntryInput => v224EntryInput(todayIso);
