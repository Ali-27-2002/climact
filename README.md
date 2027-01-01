# CLIMACT · Climate Intelligence & Action Platform

A web and mobile platform for organizations in Iraq, and later the MENA region, to collect field evidence, measure climate projects and report on them, with every figure traceable to its source.

**Status, 1 January 2027: in development, not yet used by any organization.** Finished: organizations and roles, projects with sites, plan and documents, and field data with forms, review, import and export. In progress: monthly rain and temperature for each site with their sources, and the phone app for work without signal. All of it in Arabic and English. The staging site is https://climact-staging.vercel.app; every push to `main` updates it. What has and has not been tried by real people is in the [roadmap](docs/06-roadmap.md).

## Run it

Needs Node.js 24 or newer, and `apps/web/.env.local` filled in from [.env.example](apps/web/.env.example).

```
npm install
npm run dev
```

Then open http://localhost:3000. The other commands are in [CLAUDE.md](CLAUDE.md). The phone app is in `apps/mobile` and has settings of its own, see its [.env.example](apps/mobile/.env.example).

## Climate values for any place in Iraq

Without installing the site, `services/worker` writes monthly rain and temperature for a place into a CSV file, each row with its source and method: see [its guide](services/worker/README.md).

## Put it online

See the [installation guide](docs/08-installation.md): database, website, and the weekly climate values.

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
| [08 Installation](docs/08-installation.md) | Running your own copy, step by step |
| [09 Look](docs/09-look.md) | Colours, typefaces and where they come from |
| [Contributing](CONTRIBUTING.md) | How to help, in Arabic or English |

## Licence

Copyright (C) 2026 [Ali Abbas Al Mohsen](https://github.com/ali-almohsen). CLIMACT is free software under the [GNU Affero General Public License, version 3](LICENSE): anyone may use, change and share it, and whoever runs a changed version as a service must offer its users the source code. It comes without any warranty. Libraries, fonts, maps and climate data keep the licences of their owners.
