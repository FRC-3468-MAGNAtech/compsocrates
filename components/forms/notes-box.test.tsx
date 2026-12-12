import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NotesBox } from "@/components/forms/sticky-notes-panel";
import { notesBoxText, notesForSave, setNotesBoxText } from "@/lib/sticky-notes";
import type { StickyNote } from "@/lib/forms/types";

const noop = () => undefined;
const note = (id: string, text: string, createdAt: number): StickyNote => ({ id, text, color: "yellow", createdAt });

// T-065: the practice workspace's comments drawer is the same one large text box as the Match Scout Form's notes (no sticky-note cards).
describe("NotesBox (the one large notes box, also used by the practice workspace)", () => {
  it("renders one text area with the notes' text and none of the sticky-note card controls", () => {
    const html = renderToStaticMarkup(<NotesBox notes={[note("a", "Strong auto", 1)]} onChange={noop} testId="comments-input" />);
    expect(html.match(/<textarea/g)).toHaveLength(1);
    expect(html).toContain('data-testid="comments-input"');
    expect(html).toContain("Strong auto");
    for (const gone of ["Add note", "note-card", "note-add", "Pin note", "Delete note", "Note colour"]) expect(html).not.toContain(gone);
  });

  it("keeps the default test id of the form pages' box when none is given", () => {
    expect(renderToStaticMarkup(<NotesBox notes={[]} onChange={noop} />)).toContain('data-testid="notes-box"');
  });

  it("an empty drawer saves no note, and typing saves exactly one (what the entry stores)", () => {
    expect(notesForSave([])).toEqual([]);
    const typed = setNotesBoxText([], "Died at the end", 5);
    expect(typed).toHaveLength(1);
    expect(notesForSave(typed).map((n) => n.text)).toEqual(["Died at the end"]);
    expect(notesBoxText(typed)).toBe("Died at the end");
  });
});
