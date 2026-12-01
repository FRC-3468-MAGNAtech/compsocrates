import { expect, test, type Locator, type Page } from "@playwright/test";

// T-003 and T-053: the Analytics tables in a real browser, on the fixture page (/e2e/analytics-tables): the real Match Scout table and Team table, long header
// labels, 40 rows, scrolling both ways, no login. Header and pinned cells must be fully opaque; the header rows grow with wrapped text with no gap between them;
// no label spills out of its cell.

async function open(page: Page) {
  await page.goto("/e2e/analytics-tables");
  await expect(page.getByTestId("match-table-box").locator(".table-head-cell").first()).toBeVisible();
  await expect(page.getByTestId("team-table-box").locator(".table-head-cell").first()).toBeVisible();
}

const TABLES = [
  { name: "Match Scout table", box: "match-table-box" },
  { name: "Team table", box: "team-table-box" },
];

/** The alpha of a computed colour: 1 for rgb() and color(srgb r g b), the fourth value otherwise. */
const alphaOf = (css: string): number => {
  const slash = css.match(/\/\s*([\d.]+%?)\s*\)/);
  if (slash) return slash[1].endsWith("%") ? parseFloat(slash[1]) / 100 : parseFloat(slash[1]);
  const rgba = css.match(/^rgba\(([^)]*)\)$/);
  if (rgba) {
    const parts = rgba[1].split(",").map((p) => p.trim());
    return parts.length === 4 ? parseFloat(parts[3]) : 1;
  }
  return css === "transparent" ? 0 : 1;
};

const backgrounds = (cells: Locator) => cells.evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));

test.describe("Analytics tables (T-003, T-053)", () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(!!isMobile, "desktop table layout");
  });

  for (const { name, box } of TABLES) {
    test(`${name}: every header cell and pinned cell is fully opaque, also while scrolled`, async ({ page }) => {
      await page.setViewportSize({ width: 1100, height: 800 });
      await open(page);
      const shell = page.getByTestId(box).locator(".table-shell");
      const check = async () => {
        for (const sel of [".table-head-cell", ".table-pinned-cell"]) {
          const colours = await backgrounds(page.getByTestId(box).locator(sel));
          expect(colours.length, `${name} ${sel}`).toBeGreaterThan(0);
          for (const c of colours) expect(alphaOf(c), `${name} ${sel} ${c}`).toBe(1);
        }
      };
      await check();
      await shell.evaluate((el) => {
        el.scrollTop = 400;
        el.scrollLeft = 300;
      });
      await check();
    });

    test(`${name}: no header label spills out of its cell`, async ({ page }) => {
      await page.setViewportSize({ width: 1100, height: 800 });
      await open(page);
      const cells = page.getByTestId(box).locator(".table-head-cell");
      const overflow = await cells.evaluateAll((els) =>
        els
          .map((cell) => {
            const c = cell.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(cell);
            const t = range.getBoundingClientRect();
            return { label: cell.textContent, right: Math.round(t.right - c.right), bottom: Math.round(t.bottom - c.bottom) };
          })
          .filter((o) => o.label && (o.right > 1 || o.bottom > 1))
      );
      expect(overflow).toEqual([]);
    });

    test(`${name}: the header stays pinned with no gap, and nothing shows through it, when scrolled`, async ({ page }) => {
      await page.setViewportSize({ width: 1100, height: 800 });
      await open(page);
      const boxLoc = page.getByTestId(box);
      const shell = boxLoc.locator(".table-shell");
      await shell.evaluate((el) => {
        el.scrollTop = 500;
        el.scrollLeft = 300;
      });
      const head = boxLoc.locator(".table-head-shadow");
      await expect.poll(async () => Math.round((await head.boundingBox())!.y - (await shell.boundingBox())!.y)).toBeLessThanOrEqual(2);
      // the rows of the header block touch each other (the Match Scout table has three tiers, the Team table one row)
      const rows = await head.evaluate((el) => {
        const kids = el.classList.contains("flex") && !el.querySelector(":scope > div > .table-head-cell") ? [el] : Array.from(el.children);
        return kids.map((k) => ({ top: k.getBoundingClientRect().top, bottom: k.getBoundingClientRect().bottom }));
      });
      for (let i = 1; i < rows.length; i++) expect(Math.abs(rows[i].top - rows[i - 1].bottom), `${name} header tier ${i}`).toBeLessThanOrEqual(1);
      // the header block is exactly as tall as its rows together: nothing is left uncovered under or between them
      const headBox = (await head.boundingBox())!;
      expect(Math.abs(headBox.height - (rows[rows.length - 1].bottom - rows[0].top))).toBeLessThanOrEqual(1);
      // sample points across the VISIBLE part of the header (the header block itself is as wide as the whole scrollable table): each is a header cell, not a scrolled body cell
      const shellBox = (await shell.boundingBox())!;
      const hits = await page.evaluate(
        ({ x, y, w, h }) => {
          const points: [number, number][] = [];
          for (let i = 1; i <= 8; i++) for (const fy of [0.15, 0.5, 0.85]) points.push([x + (w * i) / 9, y + h * fy]);
          return points.map(([px, py]) => !!document.elementFromPoint(px, py)?.closest(".table-head-shadow"));
        },
        { x: shellBox.x, y: headBox.y, w: Math.min(shellBox.width, 1000), h: headBox.height }
      );
      expect(hits.every(Boolean)).toBe(true);
    });
  }

  test("a header with a long label grows taller than one line and the columns still line up under it", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await open(page);
    const team = page.getByTestId("team-table-box");
    const longHeader = team.getByRole("columnheader", { name: /Endgame Climb Success Percentage/i });
    const shortHeader = team.getByRole("columnheader", { name: "Team" });
    const long = (await longHeader.boundingBox())!;
    const short = (await shortHeader.boundingBox())!;
    expect(long.height).toBeGreaterThan(44); // wrapped onto more lines instead of running on
    expect(Math.abs(long.height - short.height)).toBeLessThanOrEqual(1); // the row's cells all share the tallest height: no gaps
    // a body cell sits directly under its header cell
    const firstRowCell = team.getByRole("row").nth(1).getByRole("cell").nth(2);
    const cell = (await firstRowCell.boundingBox())!;
    const headerOfThatColumn = (await team.getByRole("columnheader").nth(2).boundingBox())!;
    expect(Math.abs(cell.x - headerOfThatColumn.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(cell.width - headerOfThatColumn.width)).toBeLessThanOrEqual(1);
  });
});
