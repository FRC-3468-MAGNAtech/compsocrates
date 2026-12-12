import type { EntryInput } from "@/lib/platform-changelog/model";
import { v223EntryInput } from "@/lib/platform-changelog/v2-2-3-entry";

// The "Start from the v2.2.3 template" draft. It FILLS THE EDITOR FORM; nothing is saved until the owner presses Save. Only the newest version has a template
// (T-325: earlier versions are published); its wording lives in `v2-2-3-entry.ts`. The v2.1.0 notes stay in `v2-entry.ts` for the seed script.

/** The "Start from the v2.2.3 template" draft (`v2-2-3-entry.ts`), dated `todayIso`. */
export const v223Template = (todayIso: string): EntryInput => v223EntryInput(todayIso);
