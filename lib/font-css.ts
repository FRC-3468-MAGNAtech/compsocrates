// T-006 step 1: the font choice as CSS and as the pre-paint script. Pure, like lib/theme-css.ts, so both are unit tested.
//
// The choice is a DEVICE preference (localStorage, key FONT_STORAGE_KEY): not tied to the account and not cleared on sign-out. `html[data-font="id"]` sets `--app-font`, which the page's
// body reads (app/globals.css). The default (Geist) sets nothing: no attribute, the plain `var(--font-sans)` rule.

import { DEFAULT_FONT_ID, FONT_CHOICES, isFontId } from "@/config/fonts";
import { storageKey } from "@/config/brand";

export const FONT_STORAGE_KEY = storageKey("font");

/** One rule per non-default choice. The default has none: with no `data-font`, `--app-font` is unset and the body falls back to `--font-sans`. */
export function fontCss(): string {
  return FONT_CHOICES.filter((f) => f.id !== DEFAULT_FONT_ID)
    .map((f) => `html[data-font="${f.id}"]{--app-font:${f.stack}}`)
    .join("\n");
}

/** Runs in <head> before the page paints: reads the saved choice and sets `data-font` (nothing for the default or a value it does not know). Never throws. */
export function fontInitScript(): string {
  return `(function(){try{
var ids=${JSON.stringify(FONT_CHOICES.map((f) => f.id).filter((id) => id !== DEFAULT_FONT_ID))};
var v=null;try{v=localStorage.getItem(${JSON.stringify(FONT_STORAGE_KEY)})}catch(e){}
if(v&&ids.indexOf(v)>=0)document.documentElement.setAttribute("data-font",v);
}catch(e){}})();`;
}

/** Saves a choice on this device and applies it now. The default is stored as "no value", like every other appearance mirror. */
export function applyFont(id: string, storage: Pick<Storage, "setItem" | "removeItem"> | null = safeStorage(), root: Pick<HTMLElement, "setAttribute" | "removeAttribute"> | null = safeRoot()): string {
  const next = isFontId(id) ? id : DEFAULT_FONT_ID;
  try {
    if (next === DEFAULT_FONT_ID) storage?.removeItem(FONT_STORAGE_KEY);
    else storage?.setItem(FONT_STORAGE_KEY, next);
  } catch {
    // storage blocked: the choice still applies to this page, it just is not remembered
  }
  if (next === DEFAULT_FONT_ID) root?.removeAttribute("data-font");
  else root?.setAttribute("data-font", next);
  return next;
}

/** The choice showing now (what the pre-paint script set), for the picker's first render. */
export function currentFont(root: Pick<HTMLElement, "getAttribute"> | null = safeRoot()): string {
  const v = root?.getAttribute("data-font");
  return isFontId(v) ? v : DEFAULT_FONT_ID;
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function safeRoot(): HTMLElement | null {
  return typeof document === "undefined" ? null : document.documentElement;
}

// A tiny store so the picker re-renders when the choice changes (applyFont notifies; the server renders the default, the client reads the attribute the pre-paint script set).
const listeners = new Set<() => void>();
export const subscribeFont = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export function chooseFont(id: string): string {
  const next = applyFont(id);
  listeners.forEach((fn) => fn());
  return next;
}
