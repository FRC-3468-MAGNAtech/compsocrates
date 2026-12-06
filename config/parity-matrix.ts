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
const p = (key: string, task: string, reason: string): MatrixRow => ({ key, kind: "planned", reason, task });

export const PARITY_MATRIX: readonly MatrixRow[] = [
  // ---- naming ----
  d("brand.label", "Each program names itself in the selector and on chips."),
  d("brand.fullName", "Each program's full name appears in copy."),
  d("brand.tagline", "The landing tagline is FRC's (shared platform line); FTC keeps its own program tagline in its config, not shown on the landing page."),
  d("brand.description", "Each program describes itself in its own words."),

  // ---- event rules and data source ----
  d("event.allianceSize", "FTC alliances have 2 robots, FRC alliances have 3."),
  d("event.seasonKind", "FRC names a season for the calendar year of its game; FTC names it for the year the season starts in."),
  d("event.unspecifiedGameId", "Old CS (FRC) records with no game field count as one game; FTC has no such legacy data."),
  d("event.keyShape", "FRC event keys come from The Blue Alliance (2026lake); FTC event codes are the season, a hyphen and the code (2025-USCALAB)."),
  d("event.codeLabel", "What the event's key is called on screen follows the key shape."),
  d("event.otherGames", "Games that have events but no scouting config are listed per program; FTC lists none."),
  d("event.eventCopy", "Each program names its own events data source and credits."),

  // ---- storage layout ----
  d("firestorePrefix", "FRC collections stay at the root of Firestore (untouched); FTC collections live under programs/ftc/."),
  d("judgeBook", "Each program's Judge Book award list is its own (FIRST's FRC awards and FTC awards differ); the book's screens are shared and read the list from config."),
  d("readEstimate","The read estimate counts each program's own collection names (scouting vs scoutEntries)."),
  d("deletion", "Account deletion lists each program's own collections and fields."),
  d("membership", "How a membership maps onto each program's own user and team documents (field names, join requests, owner fields)."),

  // ---- features ----
  p("connection.features.subIns", "T-007:sub-ins", "Sub-in requests exist for FRC only; same store pattern as announcements, built second."),
  p("connection.features.applications", "T-007:applications", "Team applications and the applications switch exist for FRC only."),
  p("connection.features.announcements", "T-007:announcements", "Team Communication (announcements, strategy notes, match alerts) exists for FRC only."),

  // ---- admin panel ----
  p("admin.platformSettings", "T-007:applications", "The platform owner's Allow team creation card reads root collections; FTC has no applications switch yet."),
  p("admin.templateSharing", "T-007:templates-recovery", "Public templates, request to publish and the owner's review exist for FRC only."),
  p("admin.tab:entries", "T-007:admin-tabs", "The Entries tab (admin entry list and App Testing listing) is not ported to FTC."),
  p("admin.tab:match-scout-ids", "T-007:admin-tabs", "The Match Scout IDs tool is not ported to FTC (it writes entry ids; owner care)."),
  p("admin.tab:practice-session-ids", "T-007:admin-tabs", "The Practice Session IDs tool is not ported to FTC (it writes session ids; owner care)."),
  p("admin.tab:setup-check", "T-007:admin-tabs", "Setup Check is not ported to FTC."),
  p("admin.tab:templates", "T-007:templates-recovery", "Template Review (platform owner) is not ported to FTC."),
  p("admin.tab:recovery", "T-007:templates-recovery", "Recovery (restore from backup, platform owner) is not ported to FTC."),

  // ---- accounts and teams ----
  d("multiTeam", "An FTC account may scout for several robot teams (field teams) and assign a member to some of them; an FRC account is one robot team."),
  p("teamSettings.ownershipTransfer", "T-007:ownership-transfer", "Ownership transfer is a root-only server route; FTC has no card for it."),

  // ---- the match library ----
  d("library.scoresRequired", "FRC hand-made matches are played matches and need both scores; FTC matches are scheduled, so a blank score means no official score yet."),
  d("library.importKind", "The events API gives FRC played matches with scores and FTC a schedule; it only picks the words of the import copy."),
  d("library.scheduledTime", "FTC hand-made matches may carry a scheduled start time; FRC matches are played."),
  d("library.editImportedScores", "An FTC admin may enter the official score of an imported scheduled match; FRC's API scores stand."),
  d("library.backfill", "The one-time Update library stamp is for FRC documents written before publishing existed; FTC has none."),
  p("library.placeholderVideoSwitch", "T-007:library-tools", "The placeholder-video switch writes the default program's team document; FTC has no equivalent yet (not yet scheduled in the sweep order)."),
  p("library.videoCsv", "T-007:library-tools", "The video CSV tool writes the default program's video map; FTC has no equivalent yet (not yet scheduled in the sweep order)."),

  // ---- practice, games and achievements ----
  d("practice.noScoreIsResult", "FRC keeps the loading skeleton until accuracy exists (CS behavior, unchanged); FTC shows the result of a session whose match has no official score yet."),
  d("practice.liveTileText", "The sentence under the Live tile names the program."),
  d("achievementMetrics", "Each program's list adds the practice-accuracy measures of its own games."),
  d("radar", "Each program's Robot Radar profiles belong to its own games."),
  d("gameDifficulty", "FTC practice difficulty cut-offs come from each FTC game's own thresholds; FRC's come from the default registry."),

  // ---- pages ----
  p("path:/judge-book", "T-007:judge-book", "Judge Book exists for FRC only; the award categories become program data and the book is built for both."),
  p("path:/analytics/match-prediction", "T-007:match-prediction", "Match Prediction exists for FRC only (it needs a predict for the FTC game plugin and the EPA decision)."),
  p("path:/analytics/accuracy-compare", "T-007:accuracy", "Accuracy Compare exists for FRC only (rescouts are a root collection; needs the T-084 check of the re-scout flow first)."),
  p("path:/analytics/accuracy-verification", "T-007:accuracy", "Accuracy Verification exists for FRC only (rescouts are a root collection; needs the T-084 check and the T-042 accuracy basis first)."),
];
