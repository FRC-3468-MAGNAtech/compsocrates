import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LeaderboardTable } from "./leaderboard-table";
import type { ScoutRescoutMarks } from "@/lib/analytics/rescout-checks";
import type { ScoutLeaderboardRow } from "@/lib/scout-stats/types";

const rows: ScoutLeaderboardRow[] = [
  { uid: "u1", name: "Ann", primaryRole: "match-scout", secondaryRoles: [], accuracy: 90, status: null, sessionsOrForms: 4, totalEntries: null, rank: 1 },
  { uid: "u2", name: "Bo", primaryRole: "match-scout", secondaryRoles: [], accuracy: 80, status: null, sessionsOrForms: 3, totalEntries: null, rank: 2 },
];

const marks = new Map<string, ScoutRescoutMarks>([
  ["u1", { verified: 2, flagged: [] }],
  ["u2", { verified: 0, flagged: [{ matchKey: "q5", eventKey: "2026arli", alliance: "red", suspicion: 70, similarity: 60, required: 95 }] }],
]);

const html = (props: Partial<Parameters<typeof LeaderboardTable>[0]>) => renderToString(<LeaderboardTable category="real-event" rows={rows} onViewDetails={() => {}} {...props} />).replace(/<!-- -->/g, "");

describe("LeaderboardTable re-scout marks (T-099)", () => {
  it("shows the verified count to everyone and the flag only to those who may see flags", () => {
    const everyone = html({ rescoutMarks: marks, showRescoutFlags: false });
    expect(everyone).toContain("Verified x2");
    expect(everyone).not.toContain("rescout-flagged");
    const reviewer = html({ rescoutMarks: marks, showRescoutFlags: true });
    expect(reviewer).toContain("Verified x2");
    expect(reviewer).toContain("Re-scout flag (70% likely)");
  });

  it("shows no marks outside Real Event or without verdicts", () => {
    expect(html({ category: "trial", rescoutMarks: marks, showRescoutFlags: true })).not.toContain("rescout-");
    expect(html({})).not.toContain("rescout-");
  });
});
