import { renderToString as render0 } from "react-dom/server";
import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { HighAccuracyCard, VerdictNote } from "@/components/analytics/verification-sections";
import type { HighAccuracyMatch } from "@/lib/analytics/accuracy-verification";
import type { RescoutVerdict } from "@/lib/analytics/rescout-verdict";

/** Server rendering separates adjacent text nodes with comment markers; the words a person reads are what the tests look for. */
const renderToString = (el: ReactElement): string => render0(el).replace(/<!-- -->/g, "");

const verdict = (over: Partial<RescoutVerdict>): RescoutVerdict => ({ status: "pending", originalAccuracy: 100, rescoutAccuracy: 100, accurate: null, required: null, similarity: null, robots: [], suspects: [], ...over });

describe("VerdictNote", () => {
  it("says an alliance is verified and needs no other re-scout", () => {
    const html = renderToString(<VerdictNote verdict={verdict({ status: "passed", accurate: true, required: 95, similarity: 98 })} />);
    expect(html).toContain("Verified");
    expect(html).toContain("98%");
    expect(html).toContain("No other re-scout is needed");
  });

  it("lists every flagged scout of a failed check with the share of the difference", () => {
    const html = renderToString(
      <VerdictNote
        verdict={verdict({
          status: "failed",
          accurate: true,
          required: 95,
          similarity: 67,
          suspects: [
            { teamNumber: 254, scoutId: "u1", scoutName: "Ann", similarity: 50, suspicion: 60 },
            { teamNumber: 971, scoutId: "u2", scoutName: "Bo", similarity: 80, suspicion: 40 },
          ],
        })}
      />
    );
    expect(html).toContain("Not verified");
    expect(html).toContain("only 67%");
    expect(html).toContain("Ann");
    expect(html).toContain("60%");
    expect(html).toContain("left out of stats");
  });

  it("explains an unconfirmed re-scout that was below the live accuracy, and renders nothing while pending", () => {
    expect(renderToString(<VerdictNote verdict={verdict({ status: "unconfirmed", accurate: false, originalAccuracy: 90, rescoutAccuracy: 80 })} />)).toContain("below the live accuracy (90%)");
    expect(renderToString(<VerdictNote verdict={verdict({ status: "pending" })} />)).toBe("");
  });
});

describe("HighAccuracyCard re-scout button", () => {
  const match: HighAccuracyMatch = {
    key: "2026arli::q5",
    eventKey: "2026arli",
    eventName: "Arkansas",
    matchKey: "q5",
    matchLabel: "Qualification 5",
    sortOrder: 1,
    matchAccuracy: 95,
    alliances: [{ alliance: "red", teams: [1, 2, 3], scouts: ["Ann"], accuracy: 95 }],
  };
  const render = (v?: RescoutVerdict) => renderToString(<HighAccuracyCard match={match} isComplete={() => false} accuracyOf={() => 100} verdictOf={() => v} onRescout={() => {}} />);

  it("offers Re-scout when there is no verdict and Re-scout again when it was not verified", () => {
    expect(render()).toContain(">Re-scout<");
    expect(render(verdict({ status: "failed", similarity: 60, required: 95 }))).toContain("Re-scout again");
  });

  it("offers nothing more once the alliance is verified", () => {
    const html = render(verdict({ status: "passed", similarity: 99, required: 95 }));
    expect(html).not.toContain("Re-scout the red alliance");
    expect(html).toContain("Verified");
  });
});
