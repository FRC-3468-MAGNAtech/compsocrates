import { BRAND } from "@/config/brand";
import { GAME_DEFINITIONS, GAME_ID_LIST } from "@/config/games";
import { DEFAULT_PROGRAM, type ProgramId } from "@/config/programs/types";
import { FTC_BUILTIN_FORMS, ftcOfficialGames } from "@/lib/ftc/games";
import { BUILTIN_FORMS, GAME_FORMS, NON_MATCH_FORM_IDS, type NonMatchFormType } from "@/lib/forms/builtin";
import { createBlankForm } from "@/lib/forms/new-form";
import type { Form } from "@/lib/forms/types";
import { buildTemplateContent, type TemplateContent } from "@/lib/templates/build";

// P23: the templates we ship. A platform owner publishes them with "Seed official templates" (Admin Panel > Template Review): they are created from the game
// registry's built-in forms (one match scout template per game of the program), the six non-match forms (each program's own built-in forms, T-196) and the blank starter, public and marked
// official, under the author name `BRAND.name`. Seeding again only adds a new version when the content has changed (accounts that used the template then see
// "Update available").

export const OFFICIAL_AUTHOR = BRAND.name;

export type OfficialTemplate = { id: string; content: TemplateContent };

function blankStarter(): Form {
  // Scoring is off: a blank form has nothing that scores yet, and a form that scores but doesn't would be unpublishable. Turn it on in Form settings.
  return { ...createBlankForm({ id: "blank", name: "Blank (standard phases)", createdBy: "", description: "Pre-Match, Autonomous, Teleoperated, Endgame and Misc, with the locked system fields. Scoring is off: turn it on in Form settings when you add points." }), scoringEnabled: false, tags: ["starter"] };
}

/** The non-match templates: the form type, the template's name and its tags (the name is the form's own). */
const NON_MATCH_TEMPLATES: readonly { type: NonMatchFormType; slug: string; name: string; tags: string[] }[] = [
  { type: "lead-scout", slug: "lead-scout", name: "Lead Scout", tags: ["lead scout", "alliance", "official"] },
  { type: "match-strategy", slug: "match-strategy", name: "Match Strategy", tags: ["strategy", "alliance", "official"] },
  { type: "drive-reflection", slug: "drive-reflection", name: "Drive Reflection", tags: ["reflection", "alliance", "official"] },
  { type: "pit-scout", slug: "pit-scout", name: "Pit Scout", tags: ["pit scout", "team", "official"] },
  { type: "team-strategy", slug: "team-strategy", name: "Team Strategy", tags: ["strategy", "team", "official"] },
  { type: "helper", slug: "helper", name: "Helper", tags: ["helper", "team", "official"] },
];

type OfficialSource = {
  /** One match scout template per game of the program: the game id, its label and year, and its built match form. */
  games: { gameId: string; label: string; year: number; form: Form }[];
  /** The program's own built-in non-match form of a type (the six team forms), or undefined when it has none of that type. */
  nonMatchForm: (type: NonMatchFormType) => Form | undefined;
};

/** A program's built-in form of one form type, from its own form list. */
const formOfType = (forms: Readonly<Record<string, Form>>) => (type: NonMatchFormType): Form | undefined => Object.values(forms).find((f) => f.formType === type);

/**
 * What each program ships. A program's own games only: the default program's registry (`GAME_ID_LIST`) does not know an FTC game and an FTC library must
 * not be seeded with the default program's forms (a template is only ever offered inside its own program).
 */
const OFFICIAL_SOURCES: Readonly<Record<ProgramId, () => OfficialSource>> = {
  frc: () => ({ games: GAME_ID_LIST.map((id) => ({ gameId: id, label: GAME_DEFINITIONS[id].label, year: GAME_DEFINITIONS[id].year, form: GAME_FORMS[GAME_DEFINITIONS[id].formId] })), nonMatchForm: (type) => BUILTIN_FORMS[NON_MATCH_FORM_IDS[type]] }),
  ftc: () => ({ games: ftcOfficialGames(), nonMatchForm: formOfType(FTC_BUILTIN_FORMS) }),
};

/** The templates a platform owner seeds for one program (none = the default program, as before). */
export function officialTemplates(program: ProgramId = DEFAULT_PROGRAM): OfficialTemplate[] {
  const source = OFFICIAL_SOURCES[program]();
  const entries: { id: string; result: ReturnType<typeof buildTemplateContent> }[] = [];

  // one match scout template per game of the program
  for (const { gameId, label, year, form } of source.games) {
    entries.push({
      id: `official-${gameId.toLowerCase().replace(/_/g, "-")}`,
      result: buildTemplateContent({ form, name: `${label} Match Scout`, description: form.description, tags: [gameId.toLowerCase().replace(/_/g, "-"), String(year), "match scout", "official"] }),
    });
  }

  entries.push({
    id: "official-blank",
    result: buildTemplateContent({ form: blankStarter(), name: "Blank (standard phases)", description: "The five standard categories and the locked system fields, ready to build on. Scoring is off until you turn it on.", tags: ["starter", "blank"] }),
  });

  // the match-based (P28) and team-based (P29) forms are public templates too, so another account can start from them
  for (const t of NON_MATCH_TEMPLATES) {
    const form = source.nonMatchForm(t.type);
    if (!form) continue;
    entries.push({ id: `official-${t.slug}`, result: buildTemplateContent({ form, name: t.name, description: form.description, tags: t.tags }) });
  }

  const failed = entries.flatMap((e) => (e.result.ok ? [] : e.result.errors));
  if (failed.length > 0) throw new Error(`The official templates must be valid: ${failed.join("; ")}`);
  return entries.map((e) => ({ id: e.id, content: (e.result as { ok: true; content: TemplateContent }).content }));
}
