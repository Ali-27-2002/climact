# CLIMACT · Climate Intelligence & Action Platform

A web and mobile platform for organizations in Iraq, and later the MENA region, to collect field evidence, measure climate projects and report on them, with every figure traceable to its source.

**Status, 28 December 2026: in development, not yet used by any organization.** Modules 1 to 3 are closed: organizations and roles, projects with sites, plan and documents, and field data with forms, review, import and export. Module 4, the phone app for work without signal, is in progress. All of it in Arabic and English. The staging site is https://climact-staging.vercel.app; every push to `main` updates it. What has and has not been tried by real people is in the [roadmap](docs/06-roadmap.md).

## Run it

Needs Node.js 24 or newer, and `apps/web/.env.local` filled in from [.env.example](apps/web/.env.example).

```
npm install
npm run dev
```

Then open http://localhost:3000. The other commands are in [CLAUDE.md](CLAUDE.md). The phone app is in `apps/mobile` and has settings of its own, see its [.env.example](apps/mobile/.env.example).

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

## Licence

Copyright (C) 2026 [Ali Abbas Al Mohsen](https://github.com/ali-almohsen). CLIMACT is free software under the [GNU Affero General Public License, version 3](LICENSE): anyone may use, change and share it, and whoever runs a changed version as a service must offer its users the source code. It comes without any warranty. Libraries, fonts, maps and climate data keep the licences of their owners.
