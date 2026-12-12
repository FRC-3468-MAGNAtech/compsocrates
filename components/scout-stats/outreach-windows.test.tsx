import { renderToString as render } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EMPTY_OUTREACH_SETTINGS, type OutreachSettings } from "@/lib/scout-stats/outreach";
import { OutreachEditor, OutreachFilter, windowRange } from "./outreach-windows";

const html = (el: React.ReactElement) => render(el).replace(/<!-- -->/g, "");
const windows = [
  { id: "a", name: "Library day", startDate: "2026-04-10", endDate: "2026-04-10" },
  { id: "b", name: "Science fair", startDate: "2026-03-04", endDate: "2026-03-05" },
];
const settings: OutreachSettings = { ...EMPTY_OUTREACH_SETTINGS, version: 2, windows };

describe("windowRange", () => {
  it("is one day or a first day to a last day", () => {
    expect(windowRange(windows[0])).toBe("2026-04-10");
    expect(windowRange(windows[1])).toBe("2026-03-04 to 2026-03-05");
  });
});

describe("OutreachFilter", () => {
  it("shows All dates by default and the chosen event's name when one is picked", () => {
    expect(html(<OutreachFilter windows={windows} value="" onChange={() => {}} />)).toContain("All dates");
    const picked = html(<OutreachFilter windows={windows} value="b" onChange={() => {}} />);
    expect(picked).toContain("Science fair");
    expect(picked).toContain('data-testid="outreach-select"');
  });
  it("an unknown id reads as every date", () => {
    expect(html(<OutreachFilter windows={windows} value="gone" onChange={() => {}} />)).toContain("All dates");
  });
});

describe("OutreachEditor", () => {
  const editor = (s: OutreachSettings) => html(<OutreachEditor program="frc" settings={s} onSaved={() => {}} onReload={() => {}} />);
  it("lists each event with its name and both days, and Save is off until something changes", () => {
    const out = editor(settings);
    expect(out).toContain('data-testid="outreach-editor"');
    expect(out).toContain('value="Library day"');
    expect(out).toContain('value="2026-03-04"');
    expect(out).toContain('value="2026-03-05"');
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*data-testid="outreach-save"|<button[^>]*data-testid="outreach-save"[^>]*disabled=""/);
  });
  it("says so when there are no events yet, and offers to add one", () => {
    const out = editor(EMPTY_OUTREACH_SETTINGS);
    expect(out).toContain("No outreach events yet.");
    expect(out).toContain('data-testid="outreach-add"');
  });
});
