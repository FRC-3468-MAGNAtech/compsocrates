# CompSocrates

Scouting for FIRST Robotics Competition (FRC) teams: match, pit, lead, strategy and drive-reflection forms, assignments, practice scouting, analytics, a Judge Book and event details. It reads and writes the existing CompSocrates Firestore data through an adapter, so it can share a project with the CompSocrates app. Three games are supported and submittable: REBUILT (2026), REEFSCAPE (2025) and CHARGED UP (2023).

## Run it
```bash
npm install
cp .env.example .env.local   # fill in Firebase, TBA and FIRST credentials
npm run dev
```
`.env.example` lists every variable with a comment (`lib/server/env.ts` is the code's list). Never point a development environment at the production Firebase project: use the emulators (below) or a copy.

## Check it
```bash
npm run lint
npm test                 # unit tests (Vitest)
npm run build            # runs the theme contrast guard, then the production build
npm run test:rules       # Firestore rules, API routes and adapter against the local emulators
npm run test:e2e         # Playwright (needs `npx playwright install chromium webkit` once)
```
`test:rules` needs Java and the Firebase CLI. It uses the demo project id in `.firebaserc`, which cannot reach a real project.

## Docs
Project documentation (architecture, features, data, operations, decisions, task tracking) lives outside this repository. See `docs/README.md`.
- `config/README.md`: where brand, event, game and API settings live.
- `CLAUDE.md`: conventions and rules for working in this repo.

## Stack
Next.js 16 (App Router), React 19, TypeScript (strict), Tailwind 4 with generated theme tokens, Radix primitives, Firebase (Auth, Firestore, Admin SDK), Vitest and Playwright. Hosted on Vercel.
