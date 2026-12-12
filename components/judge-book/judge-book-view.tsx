"use client";

import { useMemo, useState } from "react";
import { BookOpen, Plus, Trophy } from "lucide-react";
import Link from "@/components/program/link";
import { Button } from "@/components/ui/button";
import { GlassPanel } from "@/components/ui/glass-panel";
import { Input } from "@/components/ui/input";
import { AllCards, AwardSections } from "@/components/judge-book/award-sections";
import { CreateCardsDialog } from "@/components/judge-book/create-dialog";
import { DeleteCardDialog } from "@/components/judge-book/delete-card-dialog";
import { EditCardDialog } from "@/components/judge-book/edit-card-dialog";
import { ListSkeleton, LoadError, NoTeamNotice } from "@/components/judge-book/load-state";
import type { GuidelinesProps } from "@/components/judge-book/award-guidelines";
import { AwardFilterSelect } from "@/components/judge-book/award-filter-select";
import { filterCardsByAward, parseAwardFilter, searchCards, type CardDraft, type JudgeBookCard } from "@/lib/judge-book/model";
import { useProgramConfig } from "@/lib/program/context";
import { useJudgeBookSession } from "@/lib/judge-book/use-judge-book-session";

/** The Judge Book list: search, the card grid, and (for editors) add, edit and delete. */
export function JudgeBookView() {
  const book = useJudgeBookSession();
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  // An award question turned into a card starts the create dialog from it; a new key makes the dialog start over from that card (and from nothing for "Add").
  const [createStart, setCreateStart] = useState<{ key: number; draft: CardDraft | null }>({ key: 0, draft: null });
  const [editing, setEditing] = useState<JudgeBookCard | null>(null);
  const [deleting, setDeleting] = useState<JudgeBookCard | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [view, setView] = useState<"awards" | "all">("awards");

  const { judgeBook } = useProgramConfig();
  const [filterValue, setFilterValue] = useState("all");
  const filter = useMemo(() => parseAwardFilter(filterValue, judgeBook.groups), [filterValue, judgeBook.groups]);
  const visible = useMemo(() => searchCards(book.cards, search), [book.cards, search]);
  const filteredAll = useMemo(() => filterCardsByAward(visible, judgeBook.groups, filter), [visible, judgeBook.groups, filter]);
  const guidelines: GuidelinesProps = useMemo(
    () => ({
      byAward: book.guidelines,
      canEdit: book.canEditGuidelines,
      onSave: book.saveGuidelines,
      onAddCard: book.canEdit
        ? (awardId, question) => {
            setCreateStart((prev) => ({ key: prev.key + 1, draft: { prompt: question, answer: "", imageUrl: "", awards: [awardId] } }));
            setCreating(true);
          }
        : undefined,
    }),
    [book.guidelines, book.canEditGuidelines, book.saveGuidelines, book.canEdit]
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Judge Book</h1>
          <p className="text-sm text-[var(--muted-foreground)]">Build award interview notes with fast-edit cards and optional charts/images.</p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <Link href="/judge-book/awards" data-testid="judge-book-awards-link" className="inline-flex min-h-11 items-center gap-2 rounded-full px-5 text-sm font-medium glass-pill">
            <Trophy className="h-4 w-4" aria-hidden /> Awards
          </Link>
        {book.canEdit && (
          <Button
            onClick={() => {
              setCreateStart((prev) => ({ key: prev.key + 1, draft: null }));
              setCreating(true);
            }}
            className="shrink-0 gap-2"
            aria-label="Create Judge Book cards"
          >
            <Plus className="h-4 w-4" /> Add
          </Button>
        )}
        </div>
      </div>

      {book.loaded && !book.canEdit && book.hasTeam && (
        <GlassPanel className="py-4 text-sm text-[var(--muted-foreground)]">
          Read-only access. Only Judge Awards, Team Coach, Team Mentor, Team Admin, or members granted Permissions access can add or edit cards.
        </GlassPanel>
      )}

      {notice && (
        <p role="status" className="text-sm text-emerald-400">
          {notice}
        </p>
      )}

      {book.loaded && book.cards.length > 0 && (
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <Input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Judge Book cards..."
            aria-label="Search Judge Book cards"
            className="md:max-w-md"
          />
          <AwardFilterSelect groups={judgeBook.groups} value={filter} onChange={setFilterValue} />
          <div className="flex gap-2" role="group" aria-label="Show cards">
            <Button variant="glass" className="min-h-11" aria-pressed={view === "awards"} onClick={() => setView("awards")}>
              By award
            </Button>
            <Button variant="glass" className="min-h-11" aria-pressed={view === "all"} onClick={() => setView("all")}>
              All cards
            </Button>
          </div>
        </div>
      )}

      {!book.hasTeam ? (
        <NoTeamNotice />
      ) : !book.loaded ? (
        <ListSkeleton />
      ) : book.error ? (
        <LoadError error={book.error} onRetry={book.retry} />
      ) : book.cards.length === 0 ? (
        <GlassPanel className="flex flex-col items-center gap-2 py-10 text-center">
          <BookOpen className="h-8 w-8 text-[var(--muted-foreground)]" aria-hidden />
          <p className="font-semibold">No Judge Book cards yet.</p>
          {book.canEdit && <p className="text-sm text-[var(--muted-foreground)]">Use Add to create the first one.</p>}
        </GlassPanel>
      ) : visible.length === 0 ? (
        <GlassPanel className="py-10 text-center text-sm text-[var(--muted-foreground)]">No Judge Book cards match your search.</GlassPanel>
      ) : view === "awards" ? (
        <AwardSections cards={visible} filter={filter} canEdit={book.canEdit} onEdit={setEditing} onDelete={setDeleting} guidelines={guidelines} />
      ) : filteredAll.length === 0 ? (
        <GlassPanel className="py-10 text-center text-sm text-[var(--muted-foreground)]" data-testid="judge-book-filter-empty">
          No cards are filed under this filter.
        </GlassPanel>
      ) : (
        <AllCards cards={filteredAll} canEdit={book.canEdit} onEdit={setEditing} onDelete={setDeleting} />
      )}

      {/* With no card yet the book still lists the awards, so a team can write its questions before it has a single card. */}
      {book.loaded && !book.error && book.hasTeam && book.cards.length === 0 && (book.canEditGuidelines || Object.keys(book.guidelines).length > 0) && (
        <AwardSections cards={[]} canEdit={book.canEdit} onEdit={setEditing} onDelete={setDeleting} guidelines={guidelines} />
      )}

      {book.canEdit && (
        <>
          <CreateCardsDialog
            key={createStart.key}
            initial={createStart.draft}
            open={creating}
            onOpenChange={setCreating}
            onCreate={book.create}
            onCreated={(added) => setNotice(`Added ${added} Judge Book card${added === 1 ? "" : "s"}.`)}
          />
          <EditCardDialog card={editing} onClose={() => setEditing(null)} onSave={book.update} />
          <DeleteCardDialog card={deleting} onClose={() => setDeleting(null)} onDelete={book.remove} />
        </>
      )}
    </div>
  );
}
