import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Avatar } from "./avatar";

// T-024: profile picture uploads were removed; the Avatar draws the chosen Google picture, a preset, or the initials.
const GOOGLE = "https://lh3.googleusercontent.com/a/abc=s96-c";

describe("Avatar", () => {
  it("draws the Google picture lazily with its size set and the person's name as alt text", () => {
    const html = renderToString(<Avatar name="Una Lee" size="sm" avatar={{ type: "google", value: GOOGLE }} />);
    expect(html).toContain('data-avatar="google"');
    expect(html).toContain('alt="Una Lee"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('width="32"');
  });

  it("shows initials when there is no avatar, and the preset look is unchanged", () => {
    expect(renderToString(<Avatar name="Una Lee" />)).toContain('data-avatar="initials"');
    expect(renderToString(<Avatar name="Una Lee" avatar={{ type: "preset", value: "bot" }} />)).toContain('data-avatar="preset:bot"');
  });

  it("a picture that is not Google's never renders as an image", () => {
    const html = renderToString(<Avatar name="Una Lee" avatar={{ type: "google", value: "https://evil.example.com/x.webp" }} />);
    expect(html).toContain('data-avatar="initials"');
    expect(html).not.toContain("<img");
  });
});
