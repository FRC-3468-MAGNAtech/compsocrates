import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TeamSelect } from "@/components/forms/team-select";

const noop = () => undefined;
const TEAMS = [
  { teamNumber: 1111, name: "Alpha" },
  { teamNumber: 2222, name: "Beta" },
];

// T-327 / T-332: a team that already has an entry of the form at the event carries a check ("Done") on the chosen-team button.
describe("TeamSelect done mark", () => {
  it("shows the check beside a chosen team that is already done", () => {
    const html = renderToStaticMarkup(<TeamSelect id="t" label="Team" value={1111} teams={TEAMS} done={new Set([1111])} onChange={noop} />);
    expect(html).toContain('data-testid="done-mark"');
    expect(html).toContain("Done");
  });

  it("shows no check for a team not done yet, or when no done list is given", () => {
    expect(renderToStaticMarkup(<TeamSelect id="t" label="Team" value={2222} teams={TEAMS} done={new Set([1111])} onChange={noop} />)).not.toContain("done-mark");
    expect(renderToStaticMarkup(<TeamSelect id="t" label="Team" value={1111} teams={TEAMS} onChange={noop} />)).not.toContain("done-mark");
  });
});
