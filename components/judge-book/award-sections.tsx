"use client";

import { useMemo } from "react";
import { AwardGuidelines, type GuidelinesProps } from "@/components/judge-book/award-guidelines";
import { CardTile } from "@/components/judge-book/card-tile";
import { ALL_AWARDS, filterAwardLayout, layoutByAward, type AwardFilter, type AwardSection, type JudgeBookCard } from "@/lib/judge-book/model";
import { useProgramConfig } from "@/lib/program/context";

type Handlers = { canEdit: boolean; onEdit: (card: JudgeBookCard) => void; onDelete: (card: JudgeBookCard) => void; guidelines?: GuidelinesProps };

function Grid({ cards, canEdit, onEdit, onDelete }: { cards: JudgeBookCard[] } & Handlers) {
  const handlers = { canEdit, onEdit, onDelete };
  return (
    <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {cards.map((card) => (
        <li key={`${card.source}:${card.id}`}>
          <CardTile card={card} {...handlers} />
        </li>
      ))}
    </ul>
  );
}

function Section({ section, guidelines, ...handlers }: { section: AwardSection } & Handlers) {
  const count = section.cards.length;
  return (
    <section aria-labelledby={`award-${section.id}`} className="flex flex-col gap-3" data-testid={`award-section-${section.id}`}>
      <h3 id={`award-${section.id}`} className="flex items-baseline gap-2 text-base font-semibold">
        {section.label}
        <span className="text-xs font-normal text-[var(--muted-foreground)]">{count === 0 ? "no cards" : `${count} card${count === 1 ? "" : "s"}`}</span>
      </h3>
      {guidelines && <AwardGuidelines awardId={section.id} label={section.label} guidelines={guidelines} />}
      {count > 0 && <Grid cards={section.cards} {...handlers} />}
    </section>
  );
}

/**
 * The Judge Book by award: one section per award in the program's list (config order, with the card count; an award with no card yet shows "no cards"), a card under
 * every award it is filed under, then awards the list no longer has, then "Unassigned".
 */
export function AwardSections({ cards, filter = ALL_AWARDS, ...handlers }: { cards: JudgeBookCard[]; filter?: AwardFilter } & Handlers) {
  const { judgeBook } = useProgramConfig();
  const layout = useMemo(() => filterAwardLayout(layoutByAward(cards, judgeBook.groups), filter), [cards, judgeBook.groups, filter]);
  return (
    <div className="flex flex-col gap-8">
      {layout.groups.map((group) => (
        <div key={group.id} className="flex flex-col gap-5" data-testid={`award-group-${group.id}`}>
          <h2 className="text-lg font-semibold tracking-tight">{group.label}</h2>
          {group.awards.map((award) => (
            <Section key={award.id} section={award} {...handlers} />
          ))}
        </div>
      ))}
      {layout.other.length > 0 && (
        <div className="flex flex-col gap-5">
          <h2 className="text-lg font-semibold tracking-tight">Not in the list any more</h2>
          {layout.other.map((section) => (
            <Section key={section.id} section={section} {...handlers} />
          ))}
        </div>
      )}
      {layout.unassigned.length > 0 && (
        <div className="flex flex-col gap-3" data-testid="award-unassigned">
          <h2 className="text-lg font-semibold tracking-tight">
            Unassigned <span className="text-xs font-normal text-[var(--muted-foreground)]">{layout.unassigned.length} card{layout.unassigned.length === 1 ? "" : "s"}</span>
          </h2>
          <Grid cards={layout.unassigned} {...handlers} />
        </div>
      )}
    </div>
  );
}

/** The flat grid (the book as it was): every card once, newest first. */
export function AllCards({ cards, ...handlers }: { cards: JudgeBookCard[] } & Handlers) {
  return <Grid cards={cards} {...handlers} />;
}
