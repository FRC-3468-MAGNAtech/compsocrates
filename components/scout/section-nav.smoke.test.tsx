import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SectionNav, groupAnchorId } from "@/components/scout/section-nav";

const SECTIONS = [
  { id: "auto", label: "Autonomous" },
  { id: "teleop", label: "Teleoperated" },
];
const GROUPS = [
  { id: "hive", label: "Hive" },
  { id: "garden", label: "Garden" },
  { id: "flower", label: "Flower" },
];

describe("SectionNav group jump row (T-290)", () => {
  it("shows a button per group of the section in view", () => {
    const html = renderToString(<SectionNav sections={SECTIONS} activeId="teleop" groups={GROUPS} />);
    expect(html).toContain('data-testid="section-group-nav"');
    for (const g of GROUPS) expect(html).toContain(`>${g.label}</button>`);
  });

  it("has no row for a section with fewer than two groups, or before a section is in view", () => {
    expect(renderToString(<SectionNav sections={SECTIONS} activeId="auto" groups={[]} />)).not.toContain("section-group-nav");
    expect(renderToString(<SectionNav sections={SECTIONS} activeId="teleop" groups={GROUPS.slice(0, 1)} />)).not.toContain("section-group-nav");
    expect(renderToString(<SectionNav sections={SECTIONS} activeId={null} groups={GROUPS} />)).not.toContain("section-group-nav");
  });

  it("anchors each group inside its section", () => {
    expect(groupAnchorId("teleop", "hive")).toBe("teleop--group-hive");
  });
});
