/**
 * The PARITY MATRIX (T-007 step 1): WHY each way the two programs differ exists. `config/parity-diff.ts` computes the differences from the two real `ProgramConfig`
 * objects; `config/parity-matrix.test.ts` fails when a difference has no row here, and when a row here no longer matches a difference (so the list shrinks as the sweep
 * completes). The rule it serves is the Parity Rule (CLAUDE.md): FRC and FTC share one implementation; a program supplies data and config only, and a difference needs
 * a recorded reason.
 *
 * A row is one of two kinds:
 *   - `deliberate`: the programs really differ (alliance size, storage layout, each program's own games and data source). The reason says what differs and why. A
 *     deliberate difference only ever lives in data or config, never in a different control or layout for the same step.
 *   - `planned`: the other program lacks something that must exist in both (the Identicality Sweep, T-007). It carries a `task` (`T-007:<part>`); building it removes the
 *     row. The tests print the planned rows as the sweep's checklist.
 * Adding a program-specific config value without a row here fails the test: that is the point.
 */

export type MatrixRow =
  | { key: string; kind: "deliberate"; reason: string }
  | { key: string; kind: "planned"; reason: string; task: string };

const d = (key: string, reason: string): MatrixRow => ({ key, kind: "deliberate", reason });
// No planned row is open since 2026-12-07 (the last two, FTC library videos, became deliberate); kept for the next gap that must be closed.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const p = (key: string, task: string, reason: string): MatrixRow => ({ key, kind: "planned", reason, task });

export const PARITY_MATRIX: readonly MatrixRow[] = [
  // ---- naming ----
  d("brand.label", "Each program names itself in the selector and on chips."),
  d("brand.fullName", "Each program's full name appears in copy."),
  d("brand.tagline", "The landing tagline is FRC's (shared platform line); FTC keeps its own program tagline in its config, not shown on the landing page."),
  d("brand.description", "Each program describes itself in its own words."),

  // ---- event rules and data source ----
  d("event.allianceSize", "FTC alliances have 2 robots, FRC alliances have 3."),
  d("event.playoffAlliances", "T-365: FTC events size the playoff bracket from the number of teams (2, 4, 6 or 8 alliances, Competition Manual Table 13-2); FRC playoffs always have 8 alliances."),
  d("event.practiceMatches", "T-320: FTC teams play no practice matches at competitions, so FTC shows no Practice match level; FRC events have a practice schedule (scores entered by hand)."),
  d("event.seasonKind", "FRC names a season for the calendar year of its game; FTC names it for the year the season starts in."),
  d("event.unspecifiedGameId", "Old CS (FRC) records with no game field count as one game; FTC has no such legacy data."),
  d("event.keyShape", "FRC event keys come from The Blue Alliance (2026lake); FTC event codes are the season, a hyphen and the code (2025-USCALAB)."),
  d("event.codeLabel", "What the event's key is called on screen follows the key shape."),
  d("event.otherGames", "Games that have events but no scouting config are listed per program; FTC lists none."),
  d("event.championshipEnds", "Each program's season numbering differs (FRC by game year, FTC by the year the season starts), so the same Championship end date is filed under a different season year (T-234)."),
  d("event.eventCopy", "Each program names its own events data source and credits."),

  // ---- storage layout ----
  d("firestorePrefix", "FRC collections stay at the root of Firestore (untouched); FTC collections live under programs/ftc/."),
  d("judgeBook", "Each program's Judge Book award list is its own (FIRST's FRC awards and FTC awards differ); the book's screens are shared and read the list from config."),
  d("readEstimate","The read estimate counts each program's own collection names (scouting vs scoutEntries)."),
  d("deletion", "Account deletion lists each program's own collections and fields."),
  d("membership", "How a membership maps onto each program's own user and team documents (field names, join requests, owner fields)."),

  // ---- admin panel ----

  // ---- accounts and teams ----
  d("multiTeam", "An FTC account may scout for several robot teams (field teams) and assign a member to some of them; an FRC account is one robot team."),

  // ---- the match library ----
  d("library.scoresRequired", "FRC hand-made matches are played matches and need both scores; FTC matches are scheduled, so a blank score means no official score yet."),
  d("library.importKind", "The events API gives FRC played matches with scores and FTC a schedule; it only picks the words of the import copy."),
  d("library.scheduledTime", "FTC hand-made matches may carry a scheduled start time; FRC matches are played."),
  d("library.editImportedScores", "An FTC admin may enter the official score of an imported scheduled match; FRC's API scores stand."),
  d("library.backfill", "The one-time Update library stamp is for FRC documents written before publishing existed; FTC has none."),
  d("library.placeholderVideoSwitch", "FTC library matches carry no match video (they always show the timer placeholder), so there is no video to switch to a placeholder; recorded as a difference by the owner on 2026-12-07 instead of adding a video field to FTC matches."),
  d("library.videoCsv", "FTC library matches carry no match video, so there is no FTC video map to fill from a CSV; recorded as a difference by the owner on 2026-12-07 instead of adding a video field to FTC matches."),

  // ---- practice, games and achievements ----
  d("practice.noScoreIsResult", "FRC keeps the loading skeleton until accuracy exists (CS behavior, unchanged); FTC shows the result of a session whose match has no official score yet."),
  d("practice.liveTileText", "The sentence under the Live tile names the program."),
  d("verification.leadLogs", "FRC's Match Scout form has a lead mode whose logs Accuracy Verification checks junior entries against; FTC has no lead mode of Match Scout (its Lead Scout Form is a separate form), so the Lead Scout Verification Engine section is hidden there."),
  d("achievementMetrics", "Each program's list adds the practice-accuracy measures of its own games."),
  d("radar", "Each program's Robot Radar profiles belong to its own games."),
  d("gameDifficulty", "FTC practice difficulty cut-offs come from each FTC game's own thresholds; FRC's come from the default registry."),
];
