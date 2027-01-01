# Raqim (رقيم)

Open-source program for climate data, field data, MEAL and reports of climate projects, for others to install. Iraq first, built for the whole MENA region. Arabic first, English second. Called CLIMACT until 1 January 2027; the staging address and the Supabase project `climact-dev` still carry that name.

Read before working on a feature: `docs/02-prd.md` (requirements and acceptance tests), `docs/06-roadmap.md` (order and current state), `docs/03-architecture.md` (decisions).

## Commands

- `npm run dev` · `npm run lint` · `npm run typecheck` · `npm test`
- `npm run test:schema`: migrations, draft schema and isolation tests; no Docker needed
- Phone app (`apps/mobile`): `npx expo export --platform android` checks that it packages; `npx expo-doctor` checks versions. Install only versions the Expo SDK names
- Climate worker (`services/worker`, Python): `python -m pytest` there, after `pip install -r requirements.txt -r requirements-dev.txt`
- `npm run build`, then `npm run test:e2e`: browser tests run against the production build

## Rules

- One module at a time. The next one starts only after the owner has approved it.
- Never invent a climate value, a measurement or a result, not even as a placeholder on a page. Test data stays in tests.
- Every climate value shows its source, area, period, method, and whether it is observed, modelled or estimated.
- Never switch off or loosen row-level security to solve a permission problem. Every new table gets policies and is covered by the isolation sweep in `docs/schema/tests/10_tests.sql`.
- Schema changes only through a new file in `supabase/migrations/`. Files in `docs/schema/` are drafts of later modules and may still be edited.
- The Supabase secret key is server-only, and each use is listed with its reason. Never take an organization id from the client on trust.
- Keys and passwords never go into the repository or a chat.
- Log through `src/lib/log.ts`. Error messages carry codes, never names, addresses or answers.
- All text in `packages/i18n/messages`, in both languages. Layout uses start/end classes, never left/right.
- A feature is done when its tests have run and passed. Say what was not tested.
- Update the docs in the same change.
