# Raqim · رقيم

**Every figure keeps its record · لكل رقم رقيم**

[Story](docs/10-story.md) · [Install](docs/08-installation.md) · [Contribute](CONTRIBUTING.md) · [Open tasks](https://github.com/ali-almohsen/raqim/issues) · [العربية](#بالعربية)

![The Arabic home page of Raqim: a clay tablet, one golden row of which leads to a figure in a report](docs/images/home-ar.png)

A raqim is the clay tablet on which the people of ancient Iraq kept their accounts. Raqim today is an open-source program for climate data, field data and the projects of organizations, in which every figure leads back to its source.

It begins with Iraq and is built to cover the Middle East and North Africa: organizations of 23 countries can be set up, each with its time zone and map, and the climate program reads rain and temperature from Mauritania to Iran.

**Status, 1 January 2027: in development, not yet used by any organization.** All of it is in Arabic and English. The staging site is https://climact-staging.vercel.app; every push to `main` updates it. What has and has not been tried by real people is in the [roadmap](docs/06-roadmap.md).

## What it does

| Part | State |
|---|---|
| Organizations, roles and access, with two-step sign-in | Finished |
| Projects with sites on a map, activities, tasks and documents | Finished |
| Field data: build forms or import them from KoboToolbox (XLSForm), collect with photos and places, review, export | Finished |
| Monthly rain and temperature for each site since 1991, with source, method and limits | Built. Not yet tried against the real providers, and its methods need a specialist's review |
| Android app for work without signal | Built. Sending is not yet tried on a real phone |
| Indicators (MEAL) and donor reports | Planned |

![A project page in English with its parts: climate, forms, sites, activities and documents](docs/images/project-en.png)

## Run it

Needs Node.js 24 or newer, and `apps/web/.env.local` filled in from [.env.example](apps/web/.env.example).

```
npm install
npm run dev
```

Then open http://localhost:3000. The other commands are in [CLAUDE.md](CLAUDE.md). The phone app is in `apps/mobile` and has settings of its own, see its [.env.example](apps/mobile/.env.example).

## Climate values for any place in the region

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
| [09 Name and look](docs/09-look.md) | Where the name comes from, colours and typefaces |
| [10 Story](docs/10-story.md) | Why Raqim exists, in Arabic and English |
| [Contributing](CONTRIBUTING.md) | How to help, in Arabic or English |

## بالعربية

<div dir="rtl">

الرقيم هو اللوح الطيني الذي دوّن عليه أهل العراق القدماء حساباتهم. ورقيم اليوم برنامج مفتوح المصدر لبيانات المناخ والبيانات الميدانية ومشاريع المنظمات، يعود فيه كل رقم إلى مصدره.

يبدأ من العراق، وهو مبني ليشمل الشرق الأوسط وشمال أفريقيا.

**الحالة في 1 كانون الثاني 2027:** قيد التطوير، ولم تستخدمه أي منظمة بعد.

**جاهز:**

- المنظمات وصلاحيات أعضائها
- المشاريع ومواقعها وخطتها ووثائقها
- الاستمارات: بناؤها أو استيرادها من KoboToolbox، وجمع الإجابات ومراجعتها وتصديرها

**مبني وينقصه الاختبار:**

- المطر والحرارة الشهريان لكل موقع منذ 1991. لم يُجرَّب الجلب من المصادر الحقيقية بعد، وتحتاج الطرق إلى مراجعة مختص بالمناخ.
- تطبيق أندرويد للعمل من دون اتصال. لم يُجرَّب الإرسال على هاتف حقيقي بعد.

**مخطط له:** المؤشرات وتقارير المانحين.

[قصة رقيم](docs/10-story.md) · [دليل التنصيب (بالإنجليزية)](docs/08-installation.md) · [كيف تساهم](CONTRIBUTING.md) · [المهام المفتوحة](https://github.com/ali-almohsen/raqim/issues)

نرحب بالأسئلة والمساهمات بالعربية.

</div>

## Licence

Copyright (C) 2026 [Ali Abbas Al Mohsen](https://github.com/ali-almohsen). Raqim is free software under the [GNU Affero General Public License, version 3](LICENSE): anyone may use, change and share it, and whoever runs a changed version as a service must offer its users the source code. It comes without any warranty. Libraries, fonts, maps and climate data keep the licences of their owners.
