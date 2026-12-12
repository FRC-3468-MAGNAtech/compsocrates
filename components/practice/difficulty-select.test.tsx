import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ANY_TILE_CLASS, DifficultySelect } from "@/components/practice/difficulty-select";

// Live and lobby entry points exist only where the program has them: a program without them shows no tile, no heading and no dead button.
describe("DifficultySelect entry points", () => {
  const noop = () => undefined;

  it("with live and lobby handlers (the default program) shows both tiles as before", () => {
    const html = renderToStaticMarkup(<DifficultySelect onSelect={noop} onSelectLive={noop} onSelectLobby={noop} />);
    expect(html).toContain("Other ways to scout");
    expect(html).toContain("Live Practice Lobby");
    expect(html).toContain("Scout a real, livestreamed FRC match.");
    expect(html).not.toContain("Any difficulty");
  });

  it("without them (solo practice only) shows only the three difficulties and no live or lobby clutter", () => {
    const html = renderToStaticMarkup(<DifficultySelect onSelect={vi.fn()} onSelectAny={noop} />);
    expect(html).not.toContain("Other ways to scout");
    expect(html).not.toContain("Lobby");
    expect(html).not.toContain("Live");
    expect(html).not.toContain("coming soon");
    for (const label of ["Easy", "Medium", "Hard", "Any difficulty"]) expect(html).toContain(label);
  });

  // T-038: the Any tile spans the three-column row of difficulties.
  it("makes the Any difficulty tile span the three difficulty columns", () => {
    const html = renderToStaticMarkup(<DifficultySelect onSelect={vi.fn()} onSelectAny={noop} />);
    expect(html).toMatch(/data-testid="difficulty-any"[^>]*sm:col-span-3|sm:col-span-3[^>]*data-testid="difficulty-any"/);
    expect(html.match(/sm:grid-cols-3/g)).toHaveLength(1);
    expect(ANY_TILE_CLASS).toContain("sm:col-span-3");
    // The three difficulties themselves stay one column each.
    expect(html.match(/sm:col-span-3/g)).toHaveLength(1);
  });

  it("lobby alone or live alone shows just that tile", () => {
    const lobbyOnly = renderToStaticMarkup(<DifficultySelect onSelect={noop} onSelectLobby={noop} />);
    expect(lobbyOnly).toContain("Live Practice Lobby");
    expect(lobbyOnly).not.toContain("livestreamed");
    const liveOnly = renderToStaticMarkup(<DifficultySelect onSelect={noop} onSelectLive={noop} />);
    expect(liveOnly).toContain("livestreamed");
    expect(liveOnly).not.toContain("Lobby");
  });
});
