import { entryToDoc, pluginForDoc } from "@/lib/analytics/cs-docs";
import { entryValues } from "@/lib/forms/entry-values";
import type { CsDoc, FullGamePlugin } from "@/lib/games/types";
import type { ScoutEntry } from "@/lib/scout-entries";

// T-125: the game plugin and the document an entry is compared through (Accuracy Compare, the critical flag). `entryToDoc` rebuilds a CS document through the default
// program's adapter, which only knows that program's games, so an entry of a game the program layer supplies has no document there. Such a game's plugin is found by
// the form the entry was scouted with (the program's own plugins come through its data port, `ProgramData.games.plugins`) and its document is the plugin's own rebuild
// of the entry's values (a flat document when the game's field paths are its own keys). Pure.

export type EntryGameDoc = { doc: CsDoc; plugin: FullGamePlugin<string> };

/** The game plugins the program layer supplies besides the default program's (none for the default program). */
export type ProgramGamePlugins = readonly FullGamePlugin<string>[];

/** The entry's document and the plugin that owns its game; null when no plugin knows the game (a form no game owns). */
export function entryGameDoc(entry: ScoutEntry, programPlugins: ProgramGamePlugins = []): EntryGameDoc | null {
  const doc = entryToDoc(entry);
  if (doc) {
    const plugin = pluginForDoc(doc);
    return plugin ? { doc, plugin } : null;
  }
  const plugin = programPlugins.find((p) => p.formId === entry.formId) ?? null;
  const rebuilt = plugin ? plugin.valuesToDoc(entryValues(entry)) : null;
  return plugin && rebuilt ? { doc: rebuilt, plugin } : null;
}

/**
 * T-007: the document a prediction runs on. A document the default program's adapter built already carries the team number and the practice markers; one the plugin
 * rebuilt from the entry's values has only the game's fields, so the entry's team number and practice mode are added (what `buildTacticalPrediction` filters on).
 */
export function entryPredictionDoc(entry: ScoutEntry, programPlugins: ProgramGamePlugins = []): EntryGameDoc | null {
  const found = entryGameDoc(entry, programPlugins);
  if (!found || entryToDoc(entry)) return found;
  const practice = entry.source !== "event";
  return {
    plugin: found.plugin,
    doc: { ...found.doc, teamNumber: String(entry.teamNumber), matchType: entry.matchType.toLowerCase(), ...(practice ? { isPracticeScouting: true, practiceMode: entry.mode ?? "trial" } : {}) },
  };
}
