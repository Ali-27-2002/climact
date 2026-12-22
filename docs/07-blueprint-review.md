# 07 · Review of the Product & Technical Blueprint v1.0

22 December 2026 · what was taken from the blueprint, and what was not

## Taken over

| From the blueprint | Where it is now |
|---|---|
| MEAL and reports before climate data and AI | Roadmap, order of modules |
| Project states "pending approval" and "cancelled" | `02_projects.sql`, PRJ-7 |
| Responsible person and completion on activities | `02_projects.sql`, PRJ-7 |
| Attachments from the project module on | `02_projects.sql`, PRJ-6 |
| Overview dashboard | PRJ-8 |
| Organization description and website | core migration |
| Observed, modelled or estimated, stated for each dataset | `05_climate.sql`, CLI-8 |
| Excel export, logo on reports | REP-5, REP-6 |
| Concept notes, finding missing monitoring data | AI-6 |
| Working rules for Claude Code | `CLAUDE.md` |

## Decided differently

| Blueprint | Here | Reason |
|---|---|---|
| One role per person in an organization | A role in the organization and one in each project | The same person can manage one project and only collect data in another; donors see only their own project |
| `email` in profiles | Kept only in Supabase Auth | A second copy goes out of date and is one more place to leak |
| `unit` repeated on every measurement | Unit belongs to the indicator | Two units in one series would make totals wrong |
| `actual_value` can be edited | A verified value is locked; a correction is a new entry | Needed for an audit |
| Climate values stored per organization | Shared reference data | They are the same for everyone; storing them once saves space and provider requests |
| Field observations in a table of their own | Answers stay with the form version they belong to | Copying them would create two versions of the truth |
| A file linked by type and id | Real foreign keys | The database can then prevent links into another organization |
| pnpm | npm workspaces | Nothing more to install |
| Packages `shared`, `types`, `validation`, `ui` from the start | A package is created when something needs it | Phone and web cannot share visual components anyway |
| 15–21 weeks, 14-day plan | Order without dates | Depends on people, pilot partners and app store review |

## Later

- **Subscriptions and billing** (P2 in the blueprint): after a pilot has shown what organizations pay for. The prices in the blueprint remain assumptions. The AI cost estimate in document 03 shows that a $19 plan cannot include unlimited AI use.
- **Milestones, the interactive drought map and advanced MRV**: not scheduled.
