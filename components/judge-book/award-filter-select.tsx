"use client";

import { Label } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { awardFilterValue, awardLabel, type AwardFilter, type AwardGroup } from "@/lib/judge-book/model";

/**
 * T-222: the Judge Book filter. "Every award", then each category (an award group of the program's list, such as Team Attributes) followed by its awards, so the book
 * can be narrowed to one category or one award. One component for both programs: the groups come from config.
 */
export function AwardFilterSelect({ groups, value, onChange }: { groups: readonly AwardGroup[]; value: AwardFilter; onChange: (value: string) => void }) {
  const shown = value.kind === "all" ? "Every award" : value.kind === "group" ? (groups.find((group) => group.id === value.id)?.label ?? value.id) : awardLabel(groups, value.id);
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="judge-book-filter" className="shrink-0 text-sm">
        Filter
      </Label>
      <Select value={awardFilterValue(value)} onValueChange={onChange}>
        <SelectTrigger id="judge-book-filter" className="min-h-11 w-60" data-testid="judge-book-filter">
          <SelectValue>{shown}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Every award</SelectItem>
          {groups.map((group) => [
            <SelectItem key={`group:${group.id}`} value={`group:${group.id}`} className="font-semibold">
              {group.label}
            </SelectItem>,
            ...group.awards.map((award) => (
              <SelectItem key={`award:${award.id}`} value={`award:${award.id}`} className="pl-6">
                {award.label}
              </SelectItem>
            )),
          ])}
        </SelectContent>
      </Select>
    </div>
  );
}
