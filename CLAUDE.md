@AGENTS.md

# CompSocrates

CompSocrates (CS): scouting app for two FIRST programs, FRC and FTC. Next.js 16.3 / React 19 / TypeScript (strict), Tailwind 4, Firebase. One site, one repo, one Firebase project, one account across both programs. Project documentation lives OUTSIDE this repo, in the private vault `../CompSocrates Docs` (a sibling of this folder): run the `session-start` skill at the start of a session and `session-end` at the end. The git root is this folder (`CompSocrates rebuild`).

## Branches (hard rules)
- Work on `release-prep`. Commit and push there only; never to `main` or `master`; never force-push. Try `git push origin release-prep` once; if the remote is unreachable, leave commits local.
- A release is a pull request from `release-prep` into `main`, merged with "Create a merge commit". Never delete `release-prep`.
- `dev`, `membership`, `preview`, `rebuild`, `CompSocrates-v2`, backup and old branches are archival: no commits.
- Git identity is local config (Pandaiyun). No Co-Authored-By line in commits.

## Safety
- Usage is limited. Use subagents sparingly (only when the work is clearly too large to do directly, one at a time), always with model haiku, never for repo edits, builds or tests. Keep reads targeted (Glob/Grep, no re-reads) and chat output short.
- Never read, print or open `.env*`, service-account JSON, `ce-users.json` or exported JSON. Use `lib/server/env.ts` for variable names.
- No Firebase calls, deploys or scripts against a real project from a session. Tests and dev use the emulator (`npm run dev:emu`, `npm run test:rules`).
- Never commit secrets or `docs/SECURITY-NOTES.md` (git-ignored; sensitive notes live in the vault). The repository is public.
- Two read-only reference folders sit next to this one (`CompSocrates (reference)`, the live CS app copy and data-shape source of truth; `CompEpicurus (reference)`, the sister app, also kept in the git tag `pre-ce-removal`). Never modify them.
- Do not change CS's Firestore schema or scoring logic without approval. Do not round-trip source files through tools that re-encode text; use the Edit tool.

## Quota (Firebase Spark: 50,000 reads, 20,000 writes, 20,000 deletes a day)
- Browser reads go through `lib/firebase/metered.ts` only (a guard test fails on direct `getDocs`/`getDoc`/`onSnapshot` imports from `firebase/firestore`). No new realtime listeners. A read that fails must say so (`reportFirestoreError`), never show an empty list.
- Characterization tests (`lib/read-reduction.characterization.test.ts`) must not change when refactoring reads. A new reader of team entries must not add its own member `in` queries; do not add `teamId ==` to a practice read.

## Parity rule
FRC and FTC share ONE implementation per feature; a program supplies only data and config (`config/programs/{frc,ftc}.ts`, `ProgramConfig`). No program-id comparisons in `app/`, `components/` or shared code. `config/parity-guard.test.ts` and `config/brand-guard.test.ts` must pass. Every feature ships for both programs or is recorded as a deliberate difference. Pages a program lacks are hidden, never greyed out.

## Layout
- `app/(app)/[program]/...` signed-in shell (`/frc/scout`, `/ftc/scout`); `app/(marketing)` public; `app/api` server routes.
- `config/` is the only place that names a product, game, event, API or alias (`brand.ts`, `event.ts`, `games/`, `programs/`, `legacy-redirects.ts`); see `config/README.md`.
- `lib/` logic (`lib/server/` is Admin SDK code; `lib/server/env.ts` is the only reader of server env variables: add a getter and an `ENV_VARS` entry and keep `.env.example` in step). `data/cs/` is the FRC adapter, `data/ftc/` the FTC layer. `components/`, `scripts/`, `e2e/`.
- Source code writes program-relative paths (`"/scout"`): use `Link` from `@/components/program/link` and `useRouter`/`usePathname` from `@/lib/program/navigation`; build program Firestore paths with `lib/firebase/paths.ts`; ask `useProgramConfig()` and `useProgramData()`, never name a program.
- Read the account's team through `lib/our-team.ts`. Every product string, storage key and file marker comes from `config/brand.ts`. A new game is one `config/games/` entry.
- The sidebar is resolved by `lib/sidebar/resolve.ts`; pages live in `lib/nav.ts` (stable ids, never rename); page access is `lib/page-access/pages.ts`. A person is shown through `personName` / `resolveTeamLabel`, never as a uid or id.
- Person data: any code that stores a person must update the person-data registry (`lib/deletion/registry.ts`, program rows in `data/cs/deletion-entries.ts` and `lib/ftc/deletion-entries.ts`).

## Commands
- `npm run dev`, `npm run dev:emu`, `npm run build` (runs the theme contrast guard first), `npm run lint`, `npm test` (Vitest), `npm run test:rules` (needs Java and the Firebase CLI), `npm run test:e2e` (Playwright).
- Scripts under `scripts/` that touch data (`export:firestore`, `backfill:memberships`, `changelog:seed-v2`, migration) are owner-run only; none runs in the build or tests.
- Next.js here is not the one you know: read `node_modules/next/dist/docs/` before writing Next code (AGENTS.md).

## Conventions
TypeScript strict, `@/*` alias, ESLint flat config, no Prettier. Tailwind tokens (`var(--muted-foreground)`), no hardcoded colors. Touch targets 44px+ on coarse pointers, form text 16px, dialogs are bottom sheets on phones. Pure logic stays separate from Firebase code with a `*.test.ts` beside it. Small, logical commits; lint, tests and build pass before anything is called done.

## Flags (`appSettings/global`; missing = OFF unless noted; details in the vault note "Kill Switches and Flags")
| Flag | Gates |
|---|---|
| `membershipsEnabled` | multi-team memberships, switcher routes, personal mode (deploy the additive rules first) |
| `accountDeletionEnabled`, `accountDeletionRunBudget` | account deletion routes, dialog, Admin tab; per-run write budget |
| `avatarUploadsEnabled` | profile picture uploads |
| `teamCreationEnabled` | accepting team applications |
| `readMeterEnabled` | the read meter (zero reads and writes while off) |
| `snapshotRoutesEnabled` + `snapshotRoster`, `snapshotLibrary`, `snapshotFlags`, `snapshotSessions`, `snapshotEntries`; `snapshotTtl` | server-cached dataset routes (roster and library built; others answer 404) |
| `adminsSeeAllProfiles` | admins see all profiles (ON unless set false) |

## Skills
`session-start` (branch, read Current Tasks and Latest Handoff, file the Brain Dump) and `session-end` (update tasks and notes, coverage check, write the handoff). The vault must be readable: add it with `/add-dir` or `additionalDirectories` if a session cannot see it.
