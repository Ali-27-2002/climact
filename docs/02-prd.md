# 02 · Product requirements

Status: in use, revised with the Blueprint v1.0 · 22 December 2026

## 1. Problem

Climate projects in Iraq produce evidence in one tool, indicators in a spreadsheet and reports in a word processor. When a funder asks "where does this number come from?", the answer takes days and sometimes cannot be found. Climate context is either missing or copied without a source.

## 2. Users

| Person | Works on | Needs most |
|---|---|---|
| **Collector** (field staff, Arabic, mid-range Android phone) | Mobile, offline | To finish a form in the sun with no signal and trust that it was saved |
| **MEAL officer** | Web, laptop | To review submissions and turn them into indicators that survive an audit |
| **Project manager** | Web | To know what is late and to deliver the donor report on time |
| **Organization owner / admin** | Web | To control who sees what |
| **Viewer** (donor, partner, ministry) | Web, occasional | Verified results only, without raw data |
| **Researcher** | Web | Climate series with citations and an export |

## 3. Goals and measures

Targets are proposals, to be confirmed with the pilot organization.

| Goal | Measure | Target |
|---|---|---|
| No lost field data | Submissions completed on a device that never reach the server | 0 |
| Every figure is traceable | Figures in approved reports that open their evidence in one click | 100% |
| Faster reporting | Time from period end to approved report, against the pilot's own baseline | Half |
| Actually used | Collectors submitting weekly in week 6 of the pilot | 70% |

## 4. Not in version 1

Greenhouse-gas quantification or carbon credits; forecasting and early warning; custom roles; public dashboards; payment integration; real-time co-editing; tablet- or iPad-specific layouts; self-hosted installation (kept possible, not offered).

## 5. Roles

Two levels: a role in the organization, and a role in each project. Owners and admins hold every permission in every project. Members and guests see only projects they are assigned to.

| Permission | Manager | MEAL officer | Collector | Viewer |
|---|:-:|:-:|:-:|:-:|
| See project, plan and verified results | ✓ | ✓ | ✓ | ✓ |
| Submit field data | ✓ | ✓ | ✓ | |
| See restricted sites | ✓ | ✓ | ✓ | |
| See everyone's submissions, review them | ✓ | ✓ | own only | |
| Manage sites and forms | ✓ | ✓ | | |
| Indicators, measurements, verification | ✓ | ✓ | | |
| Write reports, use the assistant | ✓ | ✓ | | |
| Approve reports; edit project, team, plan and tasks | ✓ | | | |

Organization level: **owner** (transfers ownership), **admin** (members, projects, audit log), **member** (staff; sees the member directory), **guest** (external; sees only their project teammates).

**Separation of duties:** by default nobody can approve a submission they collected or verify a figure they entered. Very small teams can switch this off per project, and the change is logged.

## 6. Requirements

**M** = must for the module to be accepted, **S** = should, may follow. "Done when" is the acceptance test.

### Module 1 · Organizations and users

| ID | Requirement | | Done when |
|---|---|:-:|---|
| ORG-1 | Sign up, sign in, reset password with email; optional authenticator app | M | Works in Arabic and English; error messages never reveal whether an address is registered |
| ORG-2 | Create an organization | M | The creator becomes owner; the last owner cannot leave or be demoted |
| ORG-3 | Invite people by email | M | A link works once, only for the invited address, for 7 days, and can be revoked |
| ORG-4 | Change roles, suspend, remove | M | The person's access ends on their next request |
| ORG-5 | Belong to several organizations and switch | M | No data from the previous organization stays on screen |
| ORG-6 | Audit log | M | Every membership and settings change shows who, what and when; nobody can edit it |
| ORG-7 | Require multi-factor sign-in for the organization | S | Without it, organization data is unreachable, not just hidden |

### Module 2 · Projects

| ID | Requirement | | Done when |
|---|---|:-:|---|
| PRJ-1 | Create and edit projects with dates, funder and budget | M | Names can be given in both languages |
| PRJ-2 | Assign people to a project with a role | M | Unassigned members cannot open it, even by direct link |
| PRJ-3 | Sites as a point or area, on a map or from GeoJSON | M | Invalid shapes are refused with a clear reason; a site can be restricted |
| PRJ-4 | Activities and tasks with assignee and due date | M | An assignee can complete their own task and nothing else |
| PRJ-6 | Attach documents to a project | M | People outside the project cannot open the file, even with its address |
| PRJ-7 | Project status, including "pending approval" and "cancelled"; responsible person and completion on each activity | M | Every status change is in the audit log |
| PRJ-8 | Overview page per organization | M | Each number opens the list behind it; an empty project shows no invented figures |
| PRJ-5 | List of overdue work across projects | S | Dates follow the organization's time zone |

### Module 3 · Field data on the web

| ID | Requirement | | Done when |
|---|---|:-:|---|
| FLD-1 | Form builder: text, number, single and multiple choice, date, location, photo; required, ranges, show-if | M | Labels in both languages; preview matches the phone |
| FLD-2 | Publishing freezes a version | M | Old submissions still show the questions exactly as asked |
| FLD-3 | Review: approve, return with a note, reject | M | A reviewer cannot act on a revision they have not seen |
| FLD-4 | Mark fields as personal data | M | They are left out of exports by default |
| FLD-5 | Export CSV and GeoJSON; import CSV | M | Arabic opens correctly in Excel |
| FLD-6 | Import XLSForm (KoboToolbox, ODK) | S | Unsupported question types are listed, not dropped |

### Module 4 · Mobile, offline

| ID | Requirement | | Done when |
|---|---|:-:|---|
| MOB-1 | Everything a collector needs works in flight mode, including starting the app | M | Tested after a cold start with no network |
| MOB-2 | Nothing is lost | M | Killing the app at any point during entry or sync loses at most the current keystrokes and creates no duplicates |
| MOB-3 | Clear state for each submission: draft, waiting, sent, returned | M | Understood by 5 of 5 pilot collectors without explanation |
| MOB-4 | Photos upload separately and resume | M | Answers arrive even when photos cannot |
| MOB-5 | Local data is encrypted | M | The app refuses to store data if encryption is not active |
| MOB-6 | Offline map of the project area | S | |

### Module 5 · MEAL

| ID | Requirement | | Done when |
|---|---|:-:|---|
| MEA-1 | Results framework with indicators, baselines and targets | M | An indicator needs a definition and a means of verification; a baseline needs a date and a source |
| MEA-2 | Measurements with linked evidence | M | Verification is impossible without evidence, or while linked submissions are unapproved |
| MEA-3 | Verified figures are locked | M | A correction is a new entry linked to the old one |
| MEA-4 | Progress against target, with breakdowns | M | Percentages are never added or averaged without their numerators and denominators |

### Module 6 · Reports

| ID | Requirement | | Done when |
|---|---|:-:|---|
| REP-1 | Generate a report from a template for a period, in Arabic or English | M | Only verified measurements appear |
| REP-2 | Figures are frozen with the report version | M | Reopening an approved report a year later shows identical figures |
| REP-3 | Export to PDF and Word | M | Correct right-to-left layout, numerals and tables |
| REP-5 | Export the figures to Excel, with unit, period, verification status and source | M | Totals match the PDF of the same version |
| REP-6 | Organization name and logo on reports | S | |
| REP-4 | Approval by a manager | M | Viewers see approved versions only |

### Module 7 · Climate intelligence

| ID | Requirement | | Done when |
|---|---|:-:|---|
| CLI-1 | Every value shows source, area, period and method | M | The database refuses a value without them; one tap opens the full citation |
| CLI-2 | Rainfall and temperature by governorate, district and site | M | Values match an independent calculation from the source file |
| CLI-3 | Gaps are shown as gaps | M | No interpolation and no zero in place of missing data |
| CLI-4 | Preliminary values are marked and later replaced | M | A report keeps the value it quoted and says that it has since changed |
| CLI-5 | Map with sites and climate layers | M | Arabic labels are shaped correctly; legend, unit and resolution are visible |
| CLI-8 | Every dataset says whether its values are observed, modelled or estimated | M | The label is visible wherever a value is |
| CLI-6 | Export a series with its citation | M | |

### Module 8 · AI assistant

| ID | Requirement | | Done when |
|---|---|:-:|---|
| AI-1 | Off by default; an administrator turns it on after reading what is shared | M | |
| AI-2 | Answers questions about the project in Arabic and English | M | Each figure links to its record; if the data is not there, it says so |
| AI-3 | Drafts report sections | M | Marked as AI-assisted; a person must approve |
| AI-6 | Drafts project concept notes; points out missing monitoring data | S | Marked as AI-assisted; no figure without a source |
| AI-4 | Cannot see more than the person asking | M | Same database rules as the user interface |
| AI-5 | Monthly budget per organization | M | Stops before the limit is passed, with a clear message |

### Module 9 · Notifications and further sources

| ID | Requirement | | Done when |
|---|---|:-:|---|
| NOT-1 | Task assigned, task due, submission returned, report ready: in the app, by email, on the phone | M | Sent once, in the reader's language, and can be switched off |
| CLI-7 | ERA5-Land (Climate Data Store) and Sentinel-2 vegetation index | M | Cloudy periods are shown as missing |

## 7. Quality requirements

| Area | Requirement |
|---|---|
| Languages | Arabic is the default and is designed first. No hard-coded text. Gregorian calendar; Western numerals by default. |
| Speed | Main pages usable within 3 s on a 3G-class connection; lists of 10,000 submissions stay responsive. |
| Devices | Android 10 or newer with 3 GB of memory is the reference phone. iOS is supported. |
| Availability | Target 99.5% a month, excluding the phone app, which must work without the server. |
| Recovery | At most 15 minutes of data lost and 4 hours to restore. Restore is rehearsed before the first paying customer. |
| Privacy | Data export and deletion on request; personal data never appears in logs. |
| Accessibility | WCAG 2.1 AA on the web. |
