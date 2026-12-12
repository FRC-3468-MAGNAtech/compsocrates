import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PLATFORM } from "@/config/platform";
import { SiteFooter } from "@/components/layout/site-footer";

const root = process.cwd();

describe("SiteFooter", () => {
  const html = renderToString(<SiteFooter />);

  it("shows the copyright year, the holder as a safe new-tab link, and the team list from the platform config", () => {
    expect(html).toContain(`${new Date().getFullYear()}`);
    expect(html).toContain(`href="${PLATFORM.footer.holderHref}"`);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain(PLATFORM.footer.holder);
    expect(html).toContain(PLATFORM.footer.teams.replace(/&/g, "&amp;")); // renderToString escapes the ampersand
  });

  it("the platform config carries the agreed text and URL", () => {
    expect(PLATFORM.footer.holder).toBe("CompSocrates");
    expect(PLATFORM.footer.holderHref).toBe("https://www.magnatech3468.com/");
    expect(PLATFORM.footer.teams).toMatch(/3468/);
    expect(PLATFORM.footer.teams).toMatch(/35792/);
    expect(PLATFORM.footer.teams).toMatch(/35794/);
    expect(PLATFORM.footer.teams).toMatch(/ & .* \+ /);
  });

  it("has three links: the holder, the Buy Me a Coffee page (T-052, URL set 2026-12-08) and the public /credits page", () => {
    expect(html.match(/<a /g)?.length).toBe(3);
    expect(html).toContain("href=\"/credits\"");
    expect(html).toContain(">Credits<");
    expect(html).toContain(`href="${PLATFORM.footer.supportHref}"`);
    expect(html.toLowerCase()).not.toMatch(/changelog|privacy|terms/);
  });

  it("the holder link is always underlined so it reads as a link (owner request 2026-12-05)", () => {
    expect(html).toMatch(/<a href="[^"]*magnatech3468[^"]*"[^>]*class="[^"]*\bunderline\b[^"]*"/);
  });

  it("every footer link is always underlined, not only on hover, so they look alike (T-241)", () => {
    const withLink = renderToString(<SiteFooter supportHref="https://example.test/coffee" />);
    const classes = [...withLink.matchAll(/<a [^>]*class="([^"]*)"/g)].map((m) => m[1]);
    expect(classes).toHaveLength(3);
    for (const c of classes) {
      expect(c.split(/\s+/)).toContain("underline");
      expect(c).not.toContain("hover:underline");
    }
  });

  it("shows the Buy Me a Coffee link (new tab) next to the copyright only once a URL is set (T-052)", () => {
    expect(PLATFORM.footer.supportHref === "" || PLATFORM.footer.supportHref.startsWith("https://")).toBe(true);
    const withLink = renderToString(<SiteFooter supportHref="https://example.test/coffee" />);
    expect(withLink).toContain('href="https://example.test/coffee"');
    expect(withLink).toContain(PLATFORM.footer.supportLabel);
    expect(withLink.match(/<a /g)?.length).toBe(3);
    expect(withLink.indexOf(PLATFORM.footer.supportLabel)).toBeLessThan(withLink.indexOf(">Credits<"));
  });

  it("is plain end-of-page content: never fixed or sticky, safe-area padding on phones", () => {
    expect(html).not.toMatch(/\b(fixed|sticky)\b/);
    expect(html).toContain("env(safe-area-inset-bottom)");
  });

  it("does not hard-code the text, team list or URL in the component", () => {
    const src = readFileSync(join(root, "components/layout/site-footer.tsx"), "utf8");
    expect(src).not.toContain("magnatech3468");
    expect(src).not.toMatch(/\b3\d{4}\b/);
    expect(src).toContain("PLATFORM.footer");
  });
});

describe("one footer, used on the app shell and the public pages", () => {
  it("the app layout and the marketing layout (landing, login, signup, legal) render SiteFooter", () => {
    expect(readFileSync(join(root, "app/(app)/[program]/layout.tsx"), "utf8")).toContain("<SiteFooter");
    expect(readFileSync(join(root, "app/(marketing)/layout.tsx"), "utf8")).toContain("<SiteFooter");
  });

  it("no other component defines its own footer", () => {
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
          if (name !== "node_modules" && name !== ".next" && name !== "e2e") walk(full); // app/e2e holds test fixtures, not pages
        } else if (/\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) && !full.endsWith(join("layout", "site-footer.tsx"))) {
          if (/<footer[\s>]/.test(readFileSync(full, "utf8"))) offenders.push(full.slice(root.length + 1));
        }
      }
    };
    walk(join(root, "app"));
    walk(join(root, "components"));
    expect(offenders).toEqual([]);
  });
});
