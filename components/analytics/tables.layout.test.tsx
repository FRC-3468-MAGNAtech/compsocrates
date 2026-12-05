import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SessionIdCell, SESSION_ID_VISIBLE_CHARS } from "@/components/analytics/session-id-cell";
import { columnCanGrow, middleTruncate } from "@/lib/analytics/table-text";
import { withPracticeColumns } from "@/lib/analytics/game-schema";
import { GAMES, DEFAULT_GAME_ID } from "@/lib/analytics/game-schema";
import { themes, tokensFor } from "@/lib/themes";

// Unit tests have no layout engine, so these pin what produces the layout: the text rules, the cell markup, and the classes. The visual check
// (360px width, 2 and 3 team data) is the manual step in vault/SESSION2_RESULTS.
const root = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("middleTruncate (long ids)", () => {
  const id = "practice-session-2026-03-14T18:22:41.123Z-9f3a7c1e";
  it("keeps the start and the end and fits the limit", () => {
    const out = middleTruncate(id, SESSION_ID_VISIBLE_CHARS);
    expect(out.length).toBeLessThanOrEqual(SESSION_ID_VISIBLE_CHARS);
    expect(out.startsWith(id.slice(0, 4))).toBe(true);
    expect(out.endsWith(id.slice(-4))).toBe(true);
    expect(out).toContain("…");
  });
  it("leaves short text alone and survives tiny limits", () => {
    expect(middleTruncate("abc123", 14)).toBe("abc123");
    expect(middleTruncate("abcdefghij", 1).length).toBeLessThanOrEqual(3);
    expect(middleTruncate("", 5)).toBe("");
  });
});

describe("Session ID cell", () => {
  const id = "practice-session-2026-03-14T18:22:41.123Z-9f3a7c1e";
  const html = renderToString(<SessionIdCell value={id} />);
  it("shows the cut id, the full id in the tooltip, and a copy control with an accessible name", () => {
    expect(html).toContain(`title="${id}"`);
    expect(html).toContain("…");
    expect(html).toContain('aria-label="Copy Session ID"');
    expect(html).toContain("<button");
  });
  it("keeps the 44px touch size on coarse pointers and truncates inside its column", () => {
    expect(html).toContain("pointer-coarse:h-11");
    expect(html).toContain("pointer-coarse:w-11");
    expect(html).toContain("truncate");
    expect(html).toContain("min-w-0");
  });
  it("uses the app font: no monospace", () => {
    expect(html).not.toContain("font-mono");
  });
  it("shows a dash, no copy button, for a missing id", () => {
    const empty = renderToString(<SessionIdCell value={"—"} />);
    expect(empty).not.toContain("<button");
  });
});

describe("Session ID and Source columns", () => {
  const schema = withPracticeColumns(GAMES[DEFAULT_GAME_ID]);
  const i = schema.columns.findIndex((c) => c.key === "sessionId");
  it("the id column is a fixed-width id column, directly followed by the Source badge", () => {
    expect(schema.columns[i].type).toBe("id");
    expect(schema.columns[i + 1].key).toBe("practiceSource");
    expect(columnCanGrow(schema.columns[i].type, schema.columns[i].sticky)).toBe(false);
  });
});

describe("table surfaces", () => {
  const tables = ["components/analytics/data-table.tsx", "components/analytics/team-table.tsx"];
  it("no table, header or pinned cell uses backdrop blur (glass classes)", () => {
    for (const f of tables) {
      const src = read(f);
      expect(src, f).not.toMatch(/glass-(overlay|panel|strong|pill)/);
      // `glass-card` may only remain on the one-off "no rows" message, never on a scroller, header or cell.
      for (const line of src.split("\n").filter((l) => l.includes("glass-card"))) expect(line, f).toContain("text-center");
    }
  });
  it("the pinned header and pinned cells take the solid, token-based classes", () => {
    const css = read("app/globals.css");
    for (const cls of [".table-head-cell", ".table-pinned-cell", ".table-shell"]) {
      const block = css.slice(css.indexOf(cls + " {"), css.indexOf("}", css.indexOf(cls + " {")));
      expect(block, cls).toBeTruthy();
      expect(block, cls).not.toContain("backdrop-filter");
    }
    expect(css).toContain("--table-head-bg: color-mix(in srgb, var(--background)");
    for (const f of tables) {
      expect(read(f), f).toContain("table-head-cell");
      expect(read(f), f).toContain("table-pinned-cell");
    }
  });
  it("cells inherit the app font: no monospace in any Analytics component", () => {
    for (const f of [...tables, "components/analytics/form-summaries-rebuilt-view.tsx", "components/analytics/match-row.tsx", "app/(app)/[program]/analytics/teams/[teamNumber]/page.tsx"]) expect(read(f), f).not.toContain("font-mono");
  });
  it("a free-text column (the cycle timers, event, alliance) reads like every other cell: no own size, colour or font", () => {
    const src = read("components/analytics/data-table.tsx");
    const block = src.slice(src.indexOf('case "text":'), src.indexOf('case "id":'));
    expect(block).not.toMatch(/text-xs|text-\[|font-/);
    expect(block).not.toContain("muted-foreground");
    expect(read("components/analytics/session-id-cell.tsx")).not.toMatch(/text-xs|font-mono/);
  });
  it("cells stay inside their column and the table scrolls inside its own box", () => {
    for (const f of tables) {
      const src = read(f);
      expect(src).toContain("overflow-hidden");
      expect(src).toContain("[overflow-wrap:anywhere]");
      expect(src).toContain("overflow-auto");
      expect(src).toContain("table-shell");
    }
  });
});

// T-003: the pinned header and pinned columns are fully opaque (alpha 1) in every theme and mode, so scrolled text can never show through them.
describe("opaque table surfaces (T-003)", () => {
  const HEX6 = /^#[0-9a-f]{6}$/i;
  const tables = ["components/analytics/data-table.tsx", "components/analytics/team-table.tsx"];
  it("every theme's background, in light and dark, is a plain 6-digit hex (alpha 1), the base of both table tokens", () => {
    for (const theme of themes) {
      for (const mode of ["light", "dark"] as const) {
        expect(tokensFor(theme, mode).background, `${theme.id} ${mode}`).toMatch(HEX6);
      }
    }
  });
  it("both table tokens mix only that background with solid black: no transparent or alpha colour", () => {
    const css = read("app/globals.css");
    for (const token of ["--table-head-bg", "--table-pinned-bg"]) {
      const line = css.split("\n").find((l) => l.trim().startsWith(token + ":"));
      expect(line, token).toMatch(/color-mix\(in srgb, var\(--background\) \d+%, black \d+%\);/);
      expect(line, token).not.toMatch(/transparent|rgba|oklab/);
    }
  });
  it("header rows size to their wrapped text: a minimum height, no fixed one, and no per-cell top offset that would leave a gap", () => {
    for (const f of tables) {
      const src = read(f);
      expect(src, f).not.toMatch(/style=\{\{ height: HEADER/);
      expect(src, f).toMatch(/minHeight: HEADER/);
      expect(src, f).not.toMatch(/top: (sticky|col\.sticky) \?/);
      expect(src, f).toContain("fitColumnWidth");
    }
  });
  it("header labels are centered in their cell, in every header tier and on the sort button (owner request 2026-12-05)", () => {
    for (const f of tables) {
      const src = read(f);
      const lines = src.split("\n").filter((l) => l.includes("table-head-cell flex"));
      expect(lines.length, f).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line, f).toContain("justify-center");
        expect(line, f).toContain("text-center");
        expect(line, f).not.toMatch(/justify-(start|end)|text-left/);
      }
      const sortButton = src.split("\n").find((l) => l.includes('type="button"') === false && l.includes("items-center") && l.includes("gap-1") && l.includes("font-medium") && !l.includes("table-head-cell"))
        ?? src.split("\n").find((l) => l.includes("min-h-9 items-center"));
      expect(sortButton, f).toContain("justify-center");
      expect(sortButton, f).not.toContain("text-left");
    }
  });
  it("header labels wrap inside their cell instead of running on (no nowrap in a header)", () => {
    for (const f of tables) {
      const src = read(f);
      const head = src.slice(src.indexOf("table-head-cell"), src.indexOf("table-pinned-cell") > 0 ? src.indexOf("table-pinned-cell") : undefined);
      expect(head, f).not.toContain("whitespace-nowrap");
      expect(src, f).toContain("[overflow-wrap:anywhere]");
    }
  });
});

describe("column growth", () => {
  it("free-text columns may grow into spare room; numbers, ids, badges and pinned columns keep their width", () => {
    expect(columnCanGrow("comments", false)).toBe(true);
    expect(columnCanGrow("notes", false)).toBe(true);
    expect(columnCanGrow("score", false)).toBe(false);
    expect(columnCanGrow("id", false)).toBe(false);
    expect(columnCanGrow("badge", false)).toBe(false);
    expect(columnCanGrow("comments", true)).toBe(false);
  });
});

describe("All events table", () => {
  it("adds an Event column right after Match (a match number repeats at every event) without touching the real schema", async () => {
    const { withEventColumn } = await import("@/lib/analytics/game-schema");
    const base = GAMES[DEFAULT_GAME_ID];
    const withEvent = withEventColumn(base);
    const at = withEvent.columns.findIndex((c) => c.key === "match");
    expect(withEvent.columns[at + 1].key).toBe("event");
    expect(withEvent.columns).toHaveLength(base.columns.length + 1);
    expect(base.columns.some((c) => c.key === "event")).toBe(false);
  });
});
