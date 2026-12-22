# CLIMACT · Climate Intelligence & Action Platform

A web and mobile platform for organizations in Iraq, and later the MENA region, to collect field evidence, measure climate projects and report on them, with every figure traceable to its source.

**Status: Module 1 closed on 22 December 2026; Module 2 (projects) is in progress.** Sign-up, sign-in (also in two steps), password reset, organizations, invitations, member roles and the change log work in Arabic and English, and errors are logged. The staging site is https://climact-staging.vercel.app; every push to `main` updates it. See the [roadmap](docs/06-roadmap.md).

## Run it

Needs Node.js 24 or newer, and `apps/web/.env.local` filled in from [.env.example](apps/web/.env.example).

```
npm install
npm run dev
```

Then open http://localhost:3000. The other commands are in [CLAUDE.md](CLAUDE.md).

## Put it online

On Vercel, import the repository with `apps/web` as root directory, and set the three variables of [.env.example](apps/web/.env.example); `SITE_URL` is the address of the deployed site. In Supabase, under Authentication > URL Configuration, add that address followed by `/auth/callback**` to the redirect URLs. Then `/api/health` answers `"ok": true` when the site is configured and Supabase responds.

## Documents

| Read | For |
|---|---|
| [01 Requirements analysis](docs/01-requirements-analysis.md) | What was missing in the brief, risks, and the open questions |
| [02 Product requirements](docs/02-prd.md) | Users, roles, requirements with acceptance tests |
| [03 Architecture](docs/03-architecture.md) | System, decisions, offline sync, AI, security, testing |
| [04 Climate data](docs/04-climate-data.md) | Sources, provenance, methods |
| [05 Database schema](docs/05-database-schema.md) | Data model and the SQL files |
| [06 Roadmap](docs/06-roadmap.md) | Order of modules and current state |
| [07 Blueprint review](docs/07-blueprint-review.md) | What was taken from the Blueprint v1.0 and what was not |
