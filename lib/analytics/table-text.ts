// Text rules for the Analytics tables (Session 2). Pure, so they are unit tested.

const ELLIPSIS = "…";

/**
 * Shortens `text` to at most `max` characters by cutting the MIDDLE (`abcd…wxyz`), because the start and the end of an id are the parts people
 * recognise. Text that already fits is returned as is. `max` below 3 is treated as 3 (room for one character each side and the ellipsis).
 */
export function middleTruncate(text: string, max: number): string {
  const limit = Math.max(3, Math.floor(max));
  if (text.length <= limit) return text;
  const keep = limit - 1;
  const head = Math.ceil(keep / 2);
  const tail = keep - head;
  return `${text.slice(0, head)}${ELLIPSIS}${tail > 0 ? text.slice(text.length - tail) : ""}`;
}

/** Column types that may grow past their base width to fill a wide table (free text); numbers, ids and badges keep their width. */
export function columnCanGrow(type: string, sticky: boolean | undefined): boolean {
  if (sticky) return false;
  return type === "comments" || type === "notes" || type === "scoutName" || type === "text" || type === "match";
}

/** A conservative px width per character of a header label (12px type, semibold, uppercase in the top tiers). */
export const HEADER_CHAR_PX = 8;
/** Header cell padding (px-3 on both sides) plus its right border. */
export const HEADER_PADDING_PX = 26;
/** The sort arrow beside a sortable label, with its gap. */
export const HEADER_SORT_ICON_PX = 20;

/**
 * The narrowest a column can be while its header label still fits: the LONGEST WORD of the label on one line (a header wraps between words, so the rest of the
 * label goes on further lines), plus the cell padding and the sort arrow. Pure, so it is unit tested; the browser is the final judge, which is why the header
 * cells also break inside a word as a last resort (`overflow-wrap: anywhere`).
 */
export function headerMinWidth(label: string, sortable: boolean): number {
  const longestWord = label.split(/\s+/).reduce((max, word) => Math.max(max, word.length), 0);
  return Math.ceil(longestWord * HEADER_CHAR_PX + HEADER_PADDING_PX + (sortable ? HEADER_SORT_ICON_PX : 0));
}

/** A column's width: its base width, widened (never narrowed) so its header label fits. */
export function fitColumnWidth(width: number, label: string, sortable: boolean): number {
  return Math.max(width, headerMinWidth(label, sortable));
}

/** Copies `text` to the clipboard; false when the browser refuses (no permission, insecure page), so the caller can say so instead of pretending. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
