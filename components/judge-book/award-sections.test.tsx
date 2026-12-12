import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AwardPicker } from "@/components/judge-book/award-picker";
import { AwardSections } from "@/components/judge-book/award-sections";
import { normalizeJudgeBookCard } from "@/lib/judge-book/model";
import { ProgramProvider } from "@/lib/program/context";

vi.mock("next/navigation", () => ({ usePathname: () => "/frc/judge-book", useRouter: () => ({ push: () => {} }), useParams: () => ({}) }));

const card = (id: string, awards: string[]) => normalizeJudgeBookCard({ id, prompt: `Card ${id}`, answer: "x", awards })!;
const noop = () => {};

describe("the Judge Book by award renders each program's own list from config", () => {
  it("FRC: its groups and awards, a card under each award it is filed under, Unassigned last", () => {
    const html = renderToStaticMarkup(
      <ProgramProvider program="frc">
        <AwardSections cards={[card("a", ["quality", "imagery"]), card("b", [])]} canEdit={false} onEdit={noop} onDelete={noop} />
      </ProgramProvider>,
    );
    for (const label of ["Machine Attributes", "Team Attributes", "Submitted", "Woodie Flowers", "Rookie All-Star"]) expect(html).toContain(label);
    expect(html).not.toContain("Inspire");
    expect(html.match(/Card a/g)?.length).toBeGreaterThanOrEqual(2);
    expect(html).toContain('data-testid="award-unassigned"');
    expect(html.indexOf("award-unassigned")).toBeGreaterThan(html.indexOf("Woodie Flowers"));
  });
  it("FTC: its groups and awards, not FRC's", () => {
    const html = renderToStaticMarkup(
      <ProgramProvider program="ftc">
        <AwardSections cards={[card("a", ["inspire"])]} canEdit={false} onEdit={noop} onDelete={noop} />
      </ProgramProvider>,
    );
    for (const label of ["Innovation", "Team Attributes", "Excellence", "Judges&#x27; Choice", "Connect", "Inspire"]) expect(html).toContain(label);
    expect(html).not.toContain("Woodie Flowers");
    expect(html).not.toContain('data-testid="award-unassigned"');
    expect(html).toContain("1 card");
    expect(html).toContain("no cards");
  });
  it("an award the list no longer has is still shown, not dropped", () => {
    const html = renderToStaticMarkup(
      <ProgramProvider program="ftc">
        <AwardSections cards={[card("a", ["retired-award"])]} canEdit={false} onEdit={noop} onDelete={noop} />
      </ProgramProvider>,
    );
    expect(html).toContain("Not in the list any more");
    expect(html).toContain("retired-award");
  });
});

describe("the award picker", () => {
  it("offers one toggle per award of the program and marks the chosen ones", () => {
    const html = renderToStaticMarkup(
      <ProgramProvider program="ftc">
        <AwardPicker value={["think", "gone"]} onChange={noop} />
      </ProgramProvider>,
    );
    expect(html.match(/aria-pressed/g)?.length).toBe(11 + 1);
    expect(html.match(/aria-pressed="true"/g)?.length).toBe(2);
    expect(html).toContain("Not in the list any more");
  });
});

describe("award questions (T-109)", () => {
  const save = async () => ({ ok: true as const });
  const count = (html: string, needle: string) => html.split(needle).length - 1;

  it("a reader sees an award's questions under its heading and nothing for awards with none", () => {
    const html = renderToStaticMarkup(
      <ProgramProvider program="frc">
        <AwardSections cards={[]} canEdit={false} onEdit={noop} onDelete={noop} guidelines={{ byAward: { quality: ["How do you test the robot?"] }, canEdit: false, onSave: save }} />
      </ProgramProvider>,
    );
    expect(html).toContain("How do you test the robot?");
    expect(html).toContain("Questions to prepare (1)");
    expect(count(html, 'data-testid="award-guidelines-')).toBe(1);
    expect(html).not.toContain("Write questions");
    expect(html).not.toContain("Add as a card");
  });

  it("an editor gets a panel under every award, in both programs, with 'Add as a card' only when they can add cards", () => {
    for (const [program, awardId, total] of [["frc", "quality", 17], ["ftc", "inspire", 11]] as const) {
      const html = renderToStaticMarkup(
        <ProgramProvider program={program}>
          <AwardSections cards={[]} canEdit onEdit={noop} onDelete={noop} guidelines={{ byAward: { [awardId]: ["One?"] }, canEdit: true, onSave: save, onAddCard: noop }} />
        </ProgramProvider>,
      );
      expect(count(html, 'data-testid="award-guidelines-'), program).toBe(total);
      expect(html).toContain(`data-testid="award-guidelines-${awardId}"`);
      expect(count(html, "Write questions")).toBe(total - 1);
      expect(count(html, "Edit questions")).toBe(1);
      expect(count(html, "Add as a card: One?")).toBe(1);
    }
  });

  it("an award the list no longer has keeps its questions visible", () => {
    const html = renderToStaticMarkup(
      <ProgramProvider program="ftc">
        <AwardSections cards={[card("a", ["retired-award"])]} canEdit={false} onEdit={noop} onDelete={noop} guidelines={{ byAward: { "retired-award": ["Still asked?"] }, canEdit: false, onSave: save }} />
      </ProgramProvider>,
    );
    expect(html).toContain("Still asked?");
  });

  it("without the guidelines prop nothing about questions renders (the card views are unchanged)", () => {
    const html = renderToStaticMarkup(
      <ProgramProvider program="frc">
        <AwardSections cards={[card("a", ["quality"])]} canEdit onEdit={noop} onDelete={noop} />
      </ProgramProvider>,
    );
    expect(html).not.toContain("Questions to prepare");
  });
});
