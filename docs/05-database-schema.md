# 05 · Database schema

Status: in use, revised with the Blueprint v1.0 · 22 December 2026

> **Tested so far:** `npm run test:schema` applies every file to an empty Postgres (PGlite) with a stand-in for Supabase and runs 527 checks; all pass. Deliberately broken policies make it fail, as they should. The core migration also runs on a real Supabase project (Postgres 17), where a check with two organizations passed. **Not tested yet:** the full sweep on Supabase, and load. The file storage policies were checked there with the owner and a made-up outsider only.

The schema is real SQL, one file per area. When its turn comes, a file, or the part of it being built, becomes a migration in `supabase/migrations/`; the rest stays a draft and may still change.

| File | Module | Tables |
|---|---|---|
| [core.sql](../supabase/migrations/20261222000000_core.sql) | 1 | profiles, organizations, members, invitations, audit log, permission sets |
| [projects.sql](../supabase/migrations/20261222160000_projects.sql) | 2 | projects, project members |
| [sites.sql](../supabase/migrations/20261222170000_sites.sql) | 2 | sites |
| [plan.sql](../supabase/migrations/20261222180000_plan.sql) | 2 | activities, tasks |
| [documents.sql](../supabase/migrations/20261222190000_documents.sql) | 2 | documents, and the private place for their files |
| [open_work.sql](../supabase/migrations/20261222200000_open_work.sql) | 2 | no table: the view of unfinished work, and a check on time zones |
| [forms.sql](../supabase/migrations/20261222210000_forms.sql) | 3 | forms, form versions |
| [submissions.sql](../supabase/migrations/20261223090000_submissions.sql) | 3 | submissions, their photos, and the private place for the files |
| [review.sql](../supabase/migrations/20261223120000_review.sql) | 3 | review of submissions, corrections with the earlier answers, who may review their own |
| [import.sql](../supabase/migrations/20261228090000_import.sql) | 3 | no table: answers from a file, and the name of that file |
| [climate.sql](../supabase/migrations/20270101180000_climate.sql) | 7 | sources, datasets, methodologies, indicators, areas, ingestion runs, observations; the view `climate_values` for the site |
| [02_projects.sql](schema/02_projects.sql) | with the first background work | job queue |
| [04_meal.sql](schema/04_meal.sql) | 5 | results, indicators, targets, measurements, evidence |
| [05_climate.sql](schema/05_climate.sql) | 5, 7 | no table: climate values as evidence for a measurement |
| [06_reports_ai.sql](schema/06_reports_ai.sql) | 6, 8 | reports, versions, exports, AI conversations, messages, usage, budgets |
| [07_notifications.sql](schema/07_notifications.sql) | 9 | notifications, preferences, phones |
| [tests/](schema/tests/) | all | stand-in for Supabase, and the behaviour and isolation tests |

41 tables in total.

## 1. Main relations

```mermaid
erDiagram
  organizations ||--o{ organization_members : has
  organizations ||--o{ projects : owns
  projects ||--o{ project_members : "team"
  projects ||--o{ sites : has
  projects ||--o{ forms : has
  forms ||--o{ form_versions : "frozen as"
  form_versions ||--o{ submissions : "answered by"
  sites ||--o{ submissions : "collected at"
  sites ||--o{ areas : "outline over time"
  areas ||--o{ observations : "climate at"
  datasets ||--o{ observations : source
  methodologies ||--o{ observations : method
  ingestion_runs ||--o{ observations : "fetched in"
  projects ||--o{ results : framework
  results ||--o{ project_indicators : "measured by"
  project_indicators ||--o{ measurements : values
  measurements ||--o{ measurement_evidence : "rests on"
  submissions |o--o{ measurement_evidence : proves
  observations |o--o{ measurement_evidence : proves
  projects ||--o{ reports : has
  reports ||--o{ report_versions : "frozen as"
```

## 2. How isolation works

1. **Closed by default.** Supabase normally gives API roles access to every new table. The first migration removes that, so a forgotten permission means "no access" instead of "open".
2. **Policies ask for a permission, not a role.** For example `project_id in (select private.project_ids_with('form.write'))`. Postgres evaluates this once per query, not once per row.
3. **Links cannot cross tenants.** A child row refers to its parent by project *and* id. Even server code that skips the policies cannot attach a site of organization A to a project of organization B.
4. **Rows cannot be moved.** No role may update `organization_id` or `project_id`.
5. **The worker is not all-powerful.** It has its own role that can write climate values and export files, and cannot read submissions or members.

## 3. Rules held by the database

These hold even if application code is wrong:

- An organization always has an active owner.
- A published form version, an approved report version, a verified measurement and a climate observation never change. Corrections are new rows.
- Resending a submission never duplicates or overwrites it.
- Nobody reviews their own submission or verifies their own figure, unless the project allows it.
- A measurement cannot be verified without evidence.
- A climate value cannot exist without source, area, period and method.
- Deleting a person's account keeps the organization's records and removes the link to the person.
- The audit log only grows, and leaves out answers, exact locations and invitation secrets.

## 4. Choices worth knowing

| Choice | Reason |
|---|---|
| Answers stored as JSON beside the form version | Forms differ per project; a table per form would need schema changes by users |
| Phone creates submission ids | A retry after a lost connection is recognised |
| Both the phone's and the server's time are stored | Phone clocks are often wrong; the difference is visible |
| Moving a site creates a new area version | Earlier climate values stay tied to the outline they were computed for |
| Report templates live in code, not in a table | Nobody needs to edit them in version 1 |
| AI messages stored exactly as received | The provider requires unmodified history when a conversation continues |

## 5. Left for the implementing module

- `06_reports_ai.sql` is split in two: reports with Module 6, AI with Module 8.
- Cleaning up uploads that were announced but never finished. They are invisible to everyone except the person who began them.
- When 05 is applied, existing sites need a one-time creation of their areas.
- Purging: raw climate files, finished jobs and old notifications need retention periods.
- Splitting `observations` by year: only when it passes roughly 50 million rows.
