# 06 · Roadmap

Status: in use, revised with the Blueprint v1.0 · 22 December 2026

The project was called CLIMACT until 1 January 2027 and is now Raqim (رقيم). What was tried on `climact-dev` and climact-staging.vercel.app was tried under the old name.

## 1. Order of work

Your nine modules are kept, in a different order. MEAL and reports come before climate data, as in your blueprint: they are what an NGO pays for first, and they work without climate data. Reports come before the AI assistant, because the assistant drafts on top of the frozen figures that reports introduce. Notifications come last, because each earlier module defines what is worth notifying about.

| # | Module | Depends on | Size | Usable result |
|---|---|---|:-:|---|
| 1 | Foundation, organizations, users | — | M | An organization can sign up, invite and control its people |
| 2 | Projects, sites, tasks | 1 | M | Replaces the project spreadsheet |
| 3 | Field data on the web | 2 | L | Forms, review, export |
| 4 | Mobile, offline | 3 | L | Collectors work without signal |
| ▶ | **Pilot 1 with a real NGO** | 4 | | Decides whether to continue as planned |
| 5 | MEAL | 3 | M | Verified indicators with evidence |
| 6 | Reports | 5 | M | Donor report in Arabic and English: PDF, Word, Excel |
| ▶ | **Pilot 2: one real donor report** | 6 | | Tests the product's central promise |
| 7 | Climate intelligence (POWER, CHIRPS v3) | 2 | L | Rainfall and temperature with full provenance |
| 8 | AI assistant | 6 | M | Questions and drafts with inserted figures |
| 9 | Notifications, ERA5-Land, Sentinel-2 | 4, 7 | M | |
| ▶ | **Launch readiness** | all | M | Outside security test, restore rehearsal, terms, support |

Size is relative: M is about half of L. **There are no dates**, because they depend on who works on this (Q1), on pilot partners, and on waiting times outside our control: app store review, the CDS account, legal advice.

**If time or money runs short:** Modules 1–6 are a sellable product without climate data or AI. Climate values become a further kind of evidence for indicators when Module 7 arrives.

**Changed by the owner on 1 January 2027:** climate comes first, together with the work of organizations, and Raqim is developed as an open-source program for others to install, not as a service the owner runs. So Module 7 began before Modules 5 and 6, and pilots are no longer a condition for going on. They stay the way to learn whether the program is useful, for whoever installs it.

## 2. When a module is finished

1. Every "must" in the PRD passes its test, in Arabic and in English.
2. All earlier tests still pass, including the isolation sweep.
3. The migration was applied to staging and rolled forward from the previous version with data in it.
4. API documentation, user notes and change log are updated.
5. You have used it on staging and approved it. Only then does the next module start.

## 3. Pilot 1: continue or change course

| Question | Continue if | Otherwise |
|---|---|---|
| Is data safe? | No submission lost in the whole pilot | Stop features until solved |
| Do collectors use it? | 70% submit weekly in week 6 | Observe in the field, simplify, repeat |
| Would they leave Kobo? | The organization prefers Raqim for its next project | Make Kobo the collector, and Raqim the evidence and reporting layer |

## 4. Module 1

**Closed by the owner on 22 December 2026**, after signing in on staging and opening their organization there. Closed with these checks still open on the real project, to be done before the first outside user: a password reset, an email link that opens the site itself, an authenticator app on a real phone, a second person joining, the full isolation sweep, and alerts.

| Step | Work | Proven by | State |
|---|---|---|---|
| 1 | Repository, tools, automated build | A failing test blocks merging | Runs on GitHub for every push. Blocking a merge needs a branch rule, which is not set yet |
| 2 | Run the schema and its tests | `npm run test:schema` | Done |
| 3 | Core schema as first migration | Isolation sweep passes on Supabase itself | Applied to `climact-dev`; a two-organization check passed there. The full sweep runs on PGlite only |
| 4 | Web shell: Arabic and English, right-to-left, light and dark | `npm run test:e2e` | Done; menus grow with each module |
| 5 | Sign-up, sign-in, reset, authenticator app | ORG-1 | Sign-up, sign-in, reset: built, tested against a stand-in. A real sign-up, email confirmation and sign-in worked on `climact-dev` on 22 December 2026. Two-step sign-in: built, tested against the stand-in. Open on the real project: an email link that opens the site itself, a password reset, an authenticator app on a real phone |
| 6 | Organizations, switching, settings | ORG-2, ORG-5, ORG-7 | Built and tested on PGlite, including the rule that demands two-step sign-in. An organization was created on `climact-dev` on 22 December 2026 |
| 7 | Invitations and members | ORG-3, ORG-4 | Built and tested on PGlite with an invitation link that the inviter sends. Open: sending it by email from the site, and a second person joining on the real project |
| 8 | Audit log page | ORG-6 | Built and tested on PGlite |
| 9 | Error tracking, structured logs, staging | A deliberate error shows up with its request id | Logs: built, and the deliberate error is a browser test. Staging: https://climact-staging.vercel.app, on the free plan, using the Supabase project climact-dev. The owner signed in there. Open: alerts |

**Not included:** projects, phone app, climate data, AI, payments, public website.

**Development without Docker.** The development computer has 8 GB of memory and virtualization is switched off, so Supabase cannot run on it. Database tests use PGlite, and sign-in is developed against a hosted Supabase project that holds only test data.

**What I need from you**

| Item | When | Note |
|---|---|---|
| `supabase login` on this computer | When convenient | Until then, migrations are pasted into the SQL editor and recorded in `supabase_migrations` |
| Domain name and sender address for email | Before anyone outside the Supabase organization signs up | Until then, Supabase's built-in email reaches only members of the Supabase organization, a few messages an hour |
| Vercel account | Step 9 | Opened; Hobby plan, which is for non-commercial use only |

## 5. Module 2

Approved by the owner on 22 December 2026 and **closed by them the same day**, with the checks marked "open" below still to be done before the first outside user.

| Step | Work | Proven by | State |
|---|---|---|---|
| 1 | Projects and their teams | PRJ-1, PRJ-2, project status of PRJ-7 | Built and tested on PGlite. Applied to `climact-dev` on 22 December 2026. Creating a project worked there. Open there: a second person on a team |
| 2 | Sites on a map or from GeoJSON | PRJ-3 | Built and tested on PGlite. Applied to `climact-dev` on 22 December 2026. Adding a site by pressing on the map worked there. Open there: the map on a real phone |
| 3 | Activities and tasks | PRJ-4, rest of PRJ-7 | Built and tested on PGlite. Applied to `climact-dev` on 22 December 2026, where adding an activity and a task, and starting the task as its assignee, worked. Open there: a task for a second person |
| 4 | Documents | PRJ-6 | Built and tested on PGlite with a stand-in for file storage. Applied to `climact-dev` on 22 December 2026. Uploading, opening and deleting a file worked there; the file could not be fetched without a signed address, a signed address stopped working after a minute, and the database showed a made-up outsider neither the row nor the file. Open there: a restricted document seen by a second person, and a large file over a slow connection |
| 5 | Overview page and overdue work | PRJ-8, PRJ-5 | Built and tested on PGlite. Applied to `climact-dev` on 22 December 2026. There the numbers matched their lists, and a task was marked overdue when its date was moved to the day before. Open there: a second person's numbers |

**Decided in step 1:**

- Projects are archived, not deleted. Nobody can delete one from the site.
- Owners and admins see every project of their organization; everyone else sees only the projects they are on.
- Whoever creates a project is not put on its team automatically. They manage it as owner or admin.
- A project manager who is only a guest of the organization can change roles and remove people, but cannot add anyone, because guests may not see the member list.
- The rule that nobody approves data they entered is on for every project and cannot be switched off. Module 3 decides who may relax it.

**Decided in step 2:**

- A site is one point or one area; a file with several shapes is refused with that reason. Importing many sites at once can follow if a pilot needs it.
- Managers and MEAL officers edit sites. Collectors see all of them. Viewers do not see restricted ones at all.
- Sites are archived, not deleted.
- The change log says that a site was moved, by whom and when, but never the coordinates.
- The base map comes from OpenFreeMap; see [architecture](03-architecture.md), section 9.

**Decided in step 3:**

- Managers, owners and admins write the plan. Everyone on the project sees it.
- An assignee can start, finish and reopen their own task. Cancelling it, or changing anything else, is for whoever writes the plan.
- Activities and tasks are cancelled, not deleted, and every change is in the log.
- Only people on the project team can be chosen. Someone who is taken off the team leaves their tasks behind with nobody assigned.
- A completed activity always stands at 100 %. Otherwise completion is what the manager enters; it is not calculated from tasks.
- Notices about tasks are Module 9.

**Decided in step 4:**

- Managers, MEAL officers, owners and admins add and remove documents. Everyone on the project can open them, except restricted ones, which only those four see.
- Files up to 25 MB: PDF, Office, OpenDocument, text, CSV, pictures, GeoJSON and KML. No web pages, SVG, archives or programs.
- Deleting a document deletes the file for good, because a contract or personal data uploaded by mistake must be removable. The log keeps its name, who deleted it and when.
- A changed file is a new document; nothing is replaced. The log records additions, changes and deletions, not who opened a file.

**Decided in step 5:**

- The organization's page shows four numbers: active projects, overdue work, all open work, and work assigned to the reader. Each opens its list. Everyone counts only the projects they can see.
- Without a project there are no numbers at all, not zeros.
- Work is overdue from the day after its due date. Completed, cancelled and archived projects do not count; projects on hold do.
- The database decides what is overdue, in one view that both the numbers and the lists read, so they cannot disagree.
- Owners and admins choose the time zone in the settings, by country. A new organization starts with Iraq's, whatever its country. The times in the change log follow it too.

## 6. Module 3

**Closed by the owner on 28 December 2026.** Closed with checks still open, listed per step below and to be done before the first outside user: two real people sending and reviewing, camera and location on a real phone, a real KoboToolbox form, and Excel with an Arabic region.

Approved by the owner on 22 December 2026. Question Q2 follows the recommendation: a simple collector of our own, with import from KoboToolbox at the end.

| Step | Work | Proven by | State |
|---|---|---|---|
| 1 | Building, trying and publishing forms | FLD-1, FLD-2, marking of FLD-4 | Live on staging, tried there on 22 December 2026 with a trial form (archived). Tried only by the owner: **open** are a second person editing the same draft and a collector opening a published form |
| 2 | Filling in a form on the web, with site, location and photos | A submission is stored once, with the version it answers | Live on staging, tried there on 23 December 2026 with one trial answer, typed coordinates and one photo; the place and camera name hidden in the photo were gone after sending. Tried only by the owner: **open** are camera, location and a slow connection on a real phone, and a collector sending answers |
| 3 | Review: approve, return, reject | FLD-3 | Live on staging, tried there on 23 December 2026 with the trial answer: returned, corrected and approved by the owner, who allowed self review for this and forbade it again. **Open:** two real people, one sending and one reviewing |
| 4 | Export CSV and GeoJSON, import CSV | FLD-5, exports of FLD-4 | Live on staging since 2026-12-28. Tried there by the owner of an organization: empty table, two rows imported and one refused, the same file again stored nothing, CSV and GeoJSON downloaded. A small CSV file written like ours opened correctly in Excel with an English region. **Open:** Chrome kept the GeoJSON file as "unconfirmed" and the reason is not known; Excel with an Arabic region, a downloaded file in a map program, a real file of a partner, review of imported answers by a second real person |
| 5 | Import XLSForm | FLD-6 | On staging since 28 December 2026; there, a small workbook was read correctly, and no draft was created. Tested locally, also with a small workbook saved by Excel. **Open:** creating a draft on staging, a real form downloaded from KoboToolbox |

**Decided in step 1:**

- Managers, MEAL officers, owners and admins build forms. Collectors see a form once it is published. Viewers see no forms.
- A form has one draft at most. Publishing freezes it as a numbered version together with the form's name; a later change is a new version, and unchanged questions make none.
- When two people edit the same draft, the second save is refused and explained. Nothing is merged or overwritten.
- A question needs its text in one language at least; the other language falls back to it. Both can be entered.
- The type of a question cannot be changed after it was added. Its key, and those of its options, are never used again in the same form, so answers stay comparable across versions.
- A question can depend on one earlier question: on a choice, or on a number being at least or at most a value.
- "Preview matches the phone" is met by sharing the logic in `packages/forms`. The phone itself can only be compared in Module 4. Location and photo are placeholders in the preview until step 2.
- Forms are archived, not deleted. The log tells of creating, renaming, archiving and publishing, not of saving a draft.

**Decided in step 2:**

- Whoever may collect fills in the newest published version. If a newer one is published meanwhile, the answers keep the version that was opened. A form archived meanwhile still takes the answers already begun.
- The browser gives each submission its id, so sending again after a lost connection stores it once. If the answers were changed after an attempt that had arrived, the stored ones stay and the person is told.
- Answers are stored first, photos follow one by one. The answers name their photos in advance, so a missing one is visible, and its collector can send it later. No other photo can be added.
- Photos are reduced to 2048 pixels and turned into JPEG in the browser. This saves data and removes what the camera wrote into them, including where they were taken. At most 5 per question. The original stays on the device only.
- A place is measured by the device, with its accuracy, or typed. Which of the two is stored and shown; a corrected figure counts as typed.
- Figures are stored in Latin digits, as precisely as they were typed. Answers to questions that were hidden in the end are not stored.
- The web page needs a connection and keeps nothing on the computer, which others may use too: closing it loses unsent answers, after a warning. Working without signal is Module 4.
- Collectors read their own answers; managers, MEAL officers, owners and admins read all; viewers none. Nobody deletes answers; they change only through a correction (step 3).
- The log does not list each submission, since it names its sender and times itself.
- The server refuses answers that do not fit the questions. What another program stored past that check is marked when it is read.

**Decided in step 3:**

- Managers, MEAL officers, owners and admins review. They approve, return with a note, or reject with a note. The sender reads the note.
- A decision applies to the answers and the status that were on the reviewer's screen. If either changed meanwhile, it is refused and explained.
- A decision can be changed later, by giving a reason. Without this, one wrong click would lose field data or leave wrong data approved.
- Only the sender corrects, only answers that were returned, and with the same questions as before. The earlier answers stay readable with the reason, and what changed is marked. Sending them unchanged is allowed: the sender stands by them.
- After approval or rejection no photo can be added, so what was approved stays what was seen. The reviewer is told about photos that have not arrived.
- Nobody reviews their own answers. Owners and admins can allow it for one project (very small teams); its manager cannot. The log records the change.
- The log tells every decision and correction, without the answers and the notes. A note that a later decision replaces is not kept.
- The forms page tells how many answers wait for review, or for correction by the reader. Messages by email or phone are Module 9.

**Decided in step 4:**

- Whoever reads all answers (managers, MEAL officers, owners, admins) downloads and imports them, form by form. Collectors and viewers cannot.
- A download holds approved answers. All of them, with their status, are a choice. Rejecting with a reason is therefore how an answer is kept out of results without deleting it.
- Left out unless asked for: answers marked as personal, in any version of the form; senders' names; coordinates at restricted sites, including those that were answered there.
- One table holds the questions of all versions. Choices are written as text, times in the organization's time zone, and an answer that does not fit its question is named in a column. Photos are counted, and each row links to the site.
- On a map a submission stands at the first place that was answered, otherwise at its site; the file says which. Without either it has no place.
- CSV begins with the mark that makes Excel read Arabic, and text that Excel would run as a formula is made harmless. Excel in an Arabic region expects semicolons, so both separators are offered.
- An import has a column for the date, one for the site's code if there is one, and one per question, named by its text in either language or by its key. The browser shows what it understood, and why a row does not fit, before anything is sent. Rows that fit can be imported without the others.
- Nothing is guessed: a file with dates such as 5/6/2025 asks which part is the day, an unknown site or option is refused, and a column without a question is listed. A date without a time counts as the beginning of the day.
- Imported answers wait for review, and whoever imported them does not review them. They name their file and are never shown as measured by a device.
- The same rows are stored once, even if the connection was lost, the file has another name or someone else sends it. A row that was corrected in the file after it was imported is a new one.
- Up to 5000 rows and 5 MB per file. Photos cannot be imported; a missing required photo does not keep a row out, but is marked.
- The log does not tell who downloaded what.

**Decided in step 5:**

- Whoever builds forms imports them. The browser reads the workbook; the site gets only the questions, and only after the person has seen what will be different. No library was added for this, and the database did not change.
- An imported form is a new draft. Nothing is published without someone looking at it, because an XLSForm does not say which questions are personal.
- Taken over: text, whole and decimal numbers, ranges, one or several choices, dates, points and photos; Arabic and English texts; required; the smallest and largest value; one condition on an earlier choice or number, also from the section around the question.
- Every other question is named with its kind: notes, times, lines and areas, sound, video, files, rankings, calculations, and everything inside a repeated section.
- What is taken over differently is named too, by reason. A condition or limit is taken over exactly or reported. A question whose condition is incomplete is asked more often than in the file, never less, and is then optional, so nobody is forced to answer what was not meant for them.
- Other languages, such as Kurdish, are named; their texts are used only where there is neither Arabic nor English. A third language for forms is a question of its own.

**Start now, because they take weeks:** a pilot organization (Q5), the hosting question to two target customers (Q4), a CDS account, and local legal advice on data protection.

## 7. Module 4

Approved by the owner on 28 December 2026.

| Step | Work | Proven by | State |
|---|---|---|---|
| 1 | The app itself: Arabic and English, sign-in with the second step, encrypted storage, installed on a real phone | MOB-5: a build without encryption refuses to store anything | Built, tested with imitated encryption and network. Built on Expo's servers and installed on the owner's Android phone on 28 December 2026. The owner reports: it opened at the sign-in page, which it reaches only when SQLCipher is present; signing in worked; it opened in flight mode after being closed, still signed in; changing the language and back worked. **Open:** the second step with an authenticator app on the phone, how Arabic looks on the screen (no screenshot seen), a phone other than this one |
| 2 | Bringing projects, sites and forms to the phone through `/api/v1` | MOB-1: a cold start in flight mode shows them | Built and tested on 28 December 2026 with an imitated phone and network, and the endpoints against the real access rules. **Open:** on the owner's phone, which needs the website published and a new build |
| 3 | Filling in without signal: drafts, conditions, location, photos | MOB-1, MOB-2: the app is killed during entry | Built and tested on 28 December 2026 with an imitated phone: entry was stopped at every single write, and at most the last step was lost. **Open:** everything that needs a real phone, that is camera, gallery, location without signal, the date window, a photo taken while Android had closed the app, and large forms on a slow phone |
| 4 | Sending: answers first, photos after them, returned answers and corrections, the state of each submission | MOB-2, MOB-3, MOB-4: the app is killed and the connection cut during sending; nothing is lost or doubled | Built and tested on 1 January 2027: with an imitated phone and website, the connection was cut at every request, before and after the website heard it, and the app stopped before every write. The endpoints were tested against the real access rules. **Open:** a real phone, a real network, large photos over a slow one |
| 5 | Hard cases: expired session, another person on the same phone, removed from a project, full storage, wrong clock, an outdated app | Each case tried on the reference phone | |
| 6 | Map of the project area without signal | MOB-6, a "should" | Proposed for after Pilot 1 |

**Why in this order:** encryption, Arabic from right to left and installing on a real phone are the largest unknowns, so they come first, before anything is built on them.

**Proposed decisions:**

- Android first. Collectors in the PRD carry mid-range Android phones. The code stays usable for iPhone, but is not built or tested there; that needs a paid Apple account.
- Filling in only. Building forms, reviewing and settings stay on the web.
- Builds are made on Expo's servers. The development laptop has 8 GB of memory and no Android tools. The free plan was listed with 15 Android builds a month and waiting times ([pricing](https://expo.dev/pricing), read on 28 December 2026). Most changes reach a development build without a new build.
- During development the app is installed from a file, not from Google Play. From 30 September 2026 Google asks developers to register before their apps can be installed in Brazil, Indonesia, Singapore and Thailand, and worldwide from 2027 on ([guide](https://developer.android.com/developer-verification/guides)). To be settled before Pilot 1.
- Google Play before Pilot 1, or not, is a decision of its own. A new personal account must first run a test with 12 people for 14 days ([rule](https://support.google.com/googleplay/android-developer/answer/14151465)).
- The phone uses the same access rules as the web. It gets no secret key.

**Decided in step 1:**

- Signing in needs a connection once. After that the app opens without one, also when the session has expired; only the server can say that a session has ended, and then the app asks to sign in again without closing.
- After the password alone, a person with an authenticator app is not signed in; closing the app there starts again.
- Creating an account, resetting a password and setting up the authenticator app stay on the website.
- The app starts in Arabic unless the phone is set to English. Changing the language restarts the app, because Android mirrors the layout only at start.
- The app's identifier is `app.raqim.mobile`, since 1 January 2027. A phone with the earlier one (`app.climact.mobile`) gets the new app beside the old one, and nothing moves over. It can change until the first release on Google Play, not after.

**Decided in step 2:**

- The phone receives the whole list each time, not changes since a cursor. The reason is in the [architecture](03-architecture.md#5-offline-and-sync).
- Archived projects, sites and forms are not sent, nor are drafts of forms. Coordinates of sites are not sent before the map (step 6).
- An organization that is suspended, or asks for two-step sign-in, is listed with the reason, without its projects.
- When the access to a project ends, the phone learns it at its next contact with the server, not before.

**Decided in step 3:**

- An answer is stored as it is entered; there is no button for saving. A draft begins with the first answer, so opening a form leaves nothing behind.
- A finished form waits for sending. Until then it can be changed, after a question; it is then a draft again and has to be finished again.
- Unsent answers are listed on the first page, also when their project or form is no longer listed.
- Signing out keeps unsent answers. Until they are sent, nobody else can sign in on that phone. Planned for step 5, built now, because signing out would otherwise have deleted them.
- Sites are chosen from a list. The questions of a form are shown only when filling it in.
- Location is asked for only when the button is pressed, never in the background. Photos taken in the app are not saved to the gallery by the app; some camera apps may do so themselves.

**Decided in step 4:**

- The phone sends by itself: when the app opens or comes to the front, when a form is finished, and after a failed attempt. There is no separate button; "Update" does it too. Nothing is sent while the app is closed.
- What has arrived leaves the phone. The list "Answers you sent" comes from the website, so it is the same on a new phone.
- Answers outside the limits of a question are stored and marked for the reviewer, because the phone holds the only copy.
- While answers may be on their way they cannot be changed.
- What the website refuses stays on the phone, with the reason, until the person corrects or deletes it.

**Needed from the owner:** an Android phone, and a free Expo account that they create themselves.

## 8. Module 7

Begun on 1 January 2027, at the owner's wish before Modules 5 and 6.

| Step | Work | Proven by | State |
|---|---|---|---|
| 1 | Climate tables with their rules, monthly rain and temperature for sites, the page and the CSV file | CLI-1, CLI-3, CLI-6, CLI-8; CLI-2 for sites | Built and tested with made-up values in the providers' format. **Open:** fetching from the real providers, the worker on a real Supabase project, review of the methods by a climate specialist |
| 2 | The same for any place, from the command line | Each row carries its source | Built and tested the same way. **Open:** a run with real data |
| 3 | Governorates and districts | CLI-2 | Waits for a boundary source whose licence and version are clear |
| 4 | Map with climate layers | CLI-5 | |
| 5 | Drought index and hot days | | Waits for the specialist |
| 6 | Values quoted in reports | CLI-4 | With Module 6. The database already keeps replaced values |
