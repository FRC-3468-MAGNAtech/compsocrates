import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GuestLeaderboard } from "./guest-leaderboard";

describe("GuestLeaderboard (T-048)", () => {
  it("lists each typed name with its sessions and accuracy, in the order given", () => {
    const html = renderToString(
      <GuestLeaderboard
        rows={[
          { key: "ben", name: "Ben", sessions: 1, accuracy: 95 },
          { key: "ada", name: "Ada", sessions: 3, accuracy: 90.25 },
          { key: "cy", name: "Cy", sessions: 1, accuracy: null },
        ]}
      />
    );
    expect(html).toContain('data-testid="guest-leaderboard"');
    expect(html.indexOf("Ben")).toBeLessThan(html.indexOf("Ada"));
    expect(html).toContain("95.0%");
    expect(html).toContain("90.3%");
    expect(html).toContain("No score yet");
  });
  it("says so when there is nothing to list", () => {
    const html = renderToString(<GuestLeaderboard rows={[]} />);
    expect(html).toContain('data-testid="guest-empty"');
    expect(html).not.toContain("guest-leaderboard");
  });
});
