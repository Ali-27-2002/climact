# 03 · System architecture

Status: in use, revised with the Blueprint v1.0 · 22 December 2026

## 1. Overview

```mermaid
flowchart LR
  subgraph Clients
    M["Mobile app<br/>Expo · encrypted SQLite"]
    W["Web browser"]
  end
  subgraph Vercel["Vercel · Frankfurt"]
    N["Next.js<br/>pages, server actions<br/>/api/v1"]
  end
  subgraph Supabase["Supabase · Frankfurt"]
    A["Auth"]
    P[("Postgres + PostGIS<br/>row-level security<br/>job queue")]
    S["Storage"]
  end
  K["Worker (Python container)<br/>climate connectors, PDF"]
  C["Claude API"]
  X["NASA POWER · CHIRPS<br/>CDS · Copernicus Data Space"]
  W --> N
  M -- "sync, as the user" --> N
  M -- "photos, signed URL" --> S
  N -- "as the user" --> P
  N --> A
  N -- "figures and text only" --> C
  K -- "own limited role" --> P
  K --> S
  K --> X
```

**The rule that shapes everything:** a request reaches the database *as the signed-in user*, and Postgres itself decides what that user may see. Application code can have a bug without exposing another organization. The all-powerful Supabase service key is used only by a few named server functions, and each use is listed in one file with its reason.

## 2. Code layout

One repository, npm workspaces (npm comes with Node.js, so there is one tool less to install). No package is created before a module needs it.

| Path | Contents | From |
|---|---|---|
| `apps/web` | Next.js: pages, server actions, `/api/v1` | M1 |
| `packages/core` | Types, Zod schemas, permission names, pure business rules. No framework imports. | M1 |
| `packages/i18n` | Arabic and English messages, number and date formatting | M1 |
| `supabase` | Migrations, seed, database tests | M1 |
| `packages/forms` | Form definition, validation and show-if logic; the same code runs on phone, web and server | M3 |
| `apps/mobile` | Expo app | M4 |
| `services/worker` | Python: climate connectors (M7, run weekly by GitHub Actions), later PDF rendering (M6) | M7 |

shadcn/ui and Recharts are web-only. The phone app shares logic, types, texts and colour tokens with the web, but has its own components.

## 3. Decisions

| # | Decision | Why | Rejected | Revisit when |
|---|---|---|---|---|
| D1 | One database, shared tables, `organization_id` + row-level security | Simple to operate; isolation enforced in one place and testable | Schema or database per customer: migrations multiply with each customer | A customer contractually requires a separate database |
| D2 | Membership read live from the database, not stored in the login token | Removing someone works immediately; tokens can stay stale until refreshed | Role in token claims | Permission checks show up in slow-query data |
| D3 | Own small sync protocol: outbox up, reference data down | Submissions are written by one person and only added to, so there is nothing to merge | PowerSync (good, but another service and cost for two-way sync that is not needed); WatermelonDB (still needs our own server side) | Two people must edit the same record offline |
| D4 | Job queue as a Postgres table | A few jobs a minute; no extra service; same transaction as the data | Redis, dedicated queue | Sustained over roughly 50 jobs a second |
| D5 | Python worker in a container | Mature GeoTIFF, NetCDF and GRIB libraries; long jobs; also runs the browser that prints Arabic PDF | Doing it in Vercel functions | — |
| D6 | Claude through the Messages API with our own tool loop | Tools must run with the asking user's permissions, and history must live, and be deletable, in our database | Hosted agents, which keep session history on the provider's side | — |
| D7 | Two role levels, fixed permission sets | Covers every role in the brief; easy to test exhaustively | Custom roles | Two paying customers need something the sets cannot express |
| D8 | Versions pinned at the start of each module; latest stable, never beta | At the time of writing: Next.js 16, Expo SDK 58. ESLint stays on 9 and TypeScript on 6.0 until the Next.js lint rules support newer ones | — | Each module start |
| D9 | Open source under AGPL-3.0, decided by the owner on 28 December 2026 | Anyone may read and use the code, and whoever runs a changed version as a service must publish the changes | MIT: allows closed copies of the service; keeping the code private | Outside contributions arrive: agree on their terms before merging, or the owner alone can no longer change the licence |

## 4. API

The web app calls the shared service layer directly. The phone and later integrations use `/api/v1`, a thin HTTP layer over the same functions.

- Request and response shapes are Zod schemas in `packages/core`. An OpenAPI document is to be generated from them once someone other than our own app uses the API.
- Errors use `application/problem+json` with a stable `code`, a translated `title` and a `requestId` that also appears in the logs.
- The caller is known by the access token in the `Authorization` header. Cookies are not looked at. Answers carry `Cache-Control: no-store`, because phones keep ordinary answers in a file outside the encrypted database.
- Lists use cursors, not page numbers.
- Writes that may be retried carry an id chosen by the client.
- Limits apply per user and per organization; exceeding them returns 429 with `Retry-After`. Not built yet. One request holds at most 20 submissions, and the endpoints give and take nothing that the same person cannot also exchange with Supabase directly.
- Breaking changes need `/api/v2`. Old phone versions stay in use for months, so the server supports v1 until fewer than 1% of devices use it, and can tell an app that it must update (`updateApp`, status 426; the app understands it from the start).

| Area | First endpoints |
|---|---|
| Receiving (M4) | `GET /projects`: projects with their sites and forms; `GET /form-versions/{id}`: the questions of a version |
| Sending (M4) | `POST /sync/submissions`, `POST /sync/photos`, `GET /submissions`: what this person sent, and what became of it |
| Climate (M7) | `GET /climate/observations`, `GET /climate/observations/{id}` |
| Exports of reports (M6) | `POST /exports`, `GET /exports/{id}` |

## 5. Offline and sync

**On the phone.** SQLite is the source of truth. The user interface never waits for the network. Every answer is written as it is entered. Finishing a form turns its row from `draft` into `waiting` in one statement: the row itself is the outbox entry, so the two cannot disagree.

**Sending**, triggered when the app opens, the network returns, or the user presses the button. Background sync is a bonus, because Android and iOS do not guarantee it.

1. Take waiting submissions, oldest first, up to 20 or about 1 MB at a time.
2. The server answers for each one separately, so one bad record never blocks the rest.
3. Act on the answer:

| Answer | Phone does |
|---|---|
| `created`, `revised`, `duplicate` | Sends the photos, then deletes its copy: the website has it |
| `conflict` | Keeps its copy and explains that an earlier attempt had arrived; nothing is overwritten |
| `forbidden`, `site` (no longer there), `invalid` | Keeps the answers and explains; they can be opened and finished again |
| `unavailable`, or no connection | Tries again after 30 seconds, then after twice as long each time, up to 15 minutes, while the app is in front |

4. Photos follow one by one, straight to the file storage. The phone asks the website before each and again after it, and deletes its copy only when the website says that the photo has arrived. A photo that was interrupted is sent again from its beginning. The contents are not compared by hash; that is still open.

**What became of it.** `GET /submissions` lists the latest 50 answers of this person and all that were returned, those with their answers and the reviewer's note. A returned one becomes a draft on any phone of the same person, with the questions it was given to. Photos sent before are named, not shown.

**Validation never destroys data.** The server re-checks answers against the form. Problems are flagged for the reviewer; the submission is still stored.

**Receiving.** The phone asks when it opens, when it comes to the front, and when the user presses the button. Each time it receives the whole list of projects, sites and forms the person may see now, and replaces what it had; a project no longer listed is deleted from the phone, except unsent submissions. The first plan was to ask only for changes since a cursor. That would miss whatever becomes visible, or must disappear, because a role changed and not the thing itself. The list holds names and codes only, so it stays small. The questions are large but a published version never changes, so each is fetched once. Coordinates of sites are not sent: nothing on the phone needs them before the map, and they can endanger people.

An answer that is not exactly what the app expects, such as the sign-in page of a public network, changes nothing on the phone. What arrives after signing out is not stored.

**Signing in.** An expired session never blocks data entry. Signing in again keeps local data; when another person signs in, what the first one downloaded is deleted. A different person cannot sign in on the phone while someone else's unsent data is on it. Signing out keeps unsent answers, encrypted, with the questions they belong to; the app says so before it signs out.

**Encryption.** `expo-sqlite` with SQLCipher; the key is kept in the phone's secure storage. If SQLCipher is missing from a build, setting the key [fails silently](https://docs.expo.dev/versions/latest/sdk/sqlite/) and data would be stored in the clear. The app therefore checks `PRAGMA cipher_version` at start and refuses to continue without it. This needs a development build; Expo Go cannot be used.

**Photos.** Drawn anew at 2,048 pixels at most, which also removes what the camera wrote into them, and stored inside the encrypted database, not as files. The camera and the gallery hand over their photos as unencrypted copies in the app's own temporary folder; the app deletes these after each use and again at start. Which photos a draft has is decided by the photo table alone, so adding or removing one is a single write. Android may close the app while the camera is in front; the photo is then fetched at the next start.

Everything the app stores is in that database, including the session, which is too long for the phone's secure storage on some systems. Only the key and the chosen language are outside it. Android's automatic backup is off: it would copy the database without its key. If the key is lost, the app says so and changes nothing.

**One React.** The Expo SDK fixes the version of React, and two versions in one repository break the phone app. The website therefore uses the SDK's version.

## 6. AI assistant

**Figures are inserted by the server, not written by the model.** This is the main safeguard.

1. The model may call read-only tools: project summary, indicator progress, climate series, period comparison, submission counts, methodology text. Each runs with the user's own database permissions.
2. Every figure in a tool result carries a key, such as `fig:rain_basra_2026q1`.
3. The model writes text with those keys. The server replaces each key with the formatted value and a link to its record.
4. A check scans the finished text, in Western and Arabic digits, for numbers that did not come from a key, a date or the user's question. If it finds one, the answer is regenerated once and then withheld.

**Model.** `claude-opus-5-6` as default, set in configuration per feature. A cheaper model may replace it only if it passes the same evaluation set: about 60 questions in Arabic and English, including ones whose correct answer is "the data does not exist".

| Estimate, at list price | Opus 5.6 ($4 in / $20 out per million tokens) | Sonnet 5.6 ($2 / $10) |
|---|---|---|
| One question (15,000 in, 1,000 out) | about $0.08 | about $0.04 |
| One report draft (60,000 in, 8,000 out) | about $0.40 | about $0.20 |
| 20 people asking 5 questions on 22 days | about $176 a month | about $88 a month |

Token counts are assumptions until measured in Module 8. Prompt caching lowers the input share.

**Privacy.** Off until an administrator opts in. Opus 5.6 requires the provider to retain requests for 30 days, which the opt-in screen states. Tools return totals, never individual submissions or fields marked personal. The feature is hidden for users in countries where the provider is unavailable.

**Hostile text.** Notes in forms and documents are data. The assistant has no write tools and no internet access, so injected instructions have nothing to act with.

**Failures.** Refusals, cut-off answers and invalid structured output are handled as normal outcomes with their own message. Reports can always be completed without AI.

## 7. Security

| Threat | Control |
|---|---|
| Reading or writing another tenant's data | Row-level security; foreign keys that include the tenant; column-level grants; sweep test over every table |
| Privilege escalation | Only owners affect owners; privileged functions live in a schema the API cannot reach; members cannot edit their own role |
| Stolen session | Short access tokens, refresh rotation, session list with revoke, optional mandatory MFA |
| Malicious upload | Type allow-list, size limits, private buckets, signed URLs lasting a minute, files served from another domain and saved rather than shown. Files are not scanned for viruses |
| Leaked secrets | Kept only in platform secret stores; separate per environment; scan in the build |
| Insider changing history | Audit log cannot be updated or deleted through any application role. A database administrator could still alter it, so exports of the log go to separate storage. |
| Vulnerable dependency | Automated updates; build fails on known high-severity issues |

Location and respondent data follow the same rules plus those in the PRD (restricted sites, personal-data fields).

**Sign-in.** All of it runs on the server: forms post to server actions, and the session sits in cookies that page scripts cannot read. `proxy.ts` renews a session before a page runs; pages behind sign-in ask the auth server, so a revoked session ends at once. Email links work once, in the browser that requested them. Answers never say whether an address is registered. The only key the app uses is the publishable one.

**Two-step sign-in.** Optional for each person; an organization can demand it. Once someone has set up an authenticator app, the database itself shows a session without the second step nothing, because a stolen password is enough to call the Data API without our pages. Supabase does not offer recovery codes yet, so people are told to keep the setup key. Someone who loses both phone and key needs an administrator of the Supabase project to remove the factor after checking who they are.

**Organizations.** The address names the organization (`/ar/o/<slug>`), so two tabs can show two organizations. Someone else's organization gives the same "not found" page as one that does not exist. Switching loads a fresh page, so nothing stays in the browser's memory. Pages ask `my_org_permissions` what to offer; the policies still decide.

**Change log.** Database triggers write it, so a change made without our pages is recorded too. Owners and administrators read it. It keeps naming people who left; someone whose account was deleted appears as "deleted account".

**Documents.** The database row decides who may reach a file; the storage rules only ask whether the person can see that row. The browser sends the file straight to storage, because our host accepts only small requests, using an address that works for that one file and cannot replace another. The document appears once the database has found the file in storage and read its size and type there. The type comes from the ending of the name and is not checked against the contents. Each opening asks the database again and then hands out an address that ends after a minute. During that minute the address works for anyone who has it.

**Invitations.** The site makes a link and the inviter sends it, so inviting works before we have an email sender. The database keeps only a hash of the link, which is why it is shown once. It works for the invited address alone, and only after that address is confirmed. Opening it changes nothing, because mail scanners open links too; joining takes a press of the button. A new link for the same address replaces the open one. Only people who manage members see addresses; other members see names.

## 8. Arabic

- Layout uses logical directions (start/end) only; a unit test rejects left/right.
- Fonts are bundled and cover Arabic, Kurdish and Latin.
- MapLibre joins and orders Arabic letters itself since version 6; the former plugin is not needed.
- Charts keep time running left to right; labels and legends are mirrored. To be confirmed with pilot users.
- PDF is printed by Chromium in the worker, since JavaScript PDF libraries are unreliable with Arabic shaping. Word files set right-to-left at paragraph and table level.

## 9. Maps

Base map: the public OpenFreeMap service, chosen by the owner on 22 December 2026. It is free for commercial use, needs no key, and shows street detail with Arabic names. The credit line is shown on the map.

What this choice means:

- **Privacy.** The service sees which part of the map a reader has open, and its error logs may hold an address for up to 7 days. It never receives a site's name, code or marker. For restricted sites this still says that someone looks at that place.
- **No guarantee.** It may stop at any time. Then the page shows a plain map, and sites can still be added by coordinates or file; a browser test covers this.
- **Way back.** The address is in one place, `src/lib/base-map.ts`. The alternative is a file on our own storage: measured on 22 December 2026, Iraq takes 29 MB with towns and main roads (zoom 11) and 131 MB with small streets (zoom 13). To be decided again before the first pilot, and needed anyway for offline maps on the phone.

Boundaries come from the climate reference tables and always show source and version.

## 10. Operations

| Topic | Approach |
|---|---|
| Environments | Local; preview for each pull request on a database branch with synthetic data; staging; production |
| Release | Build runs type check, lint, tests and migration check. Migrations go first and stay compatible with the previous version. |
| Monitoring | Error tracking and structured logs with request id and organization id, never answers or names. Alerts: error rate, dead jobs, age of climate data, AI spend |
| Backup | Point-in-time recovery ($100 a month for 7 days), plus a weekly encrypted copy with another provider, including files |
| Known base cost | Supabase Pro from $25 a month plus recovery. Vercel, worker, email and monitoring are to be quoted at Module 1. [Pricing](https://supabase.com/pricing) |

**Finding an error.** `proxy.ts` gives every page request an id and returns it as `x-request-id`. An unexpected error writes one JSON line with that id, the code the person sees on the error page, the route and the organization's address name. The code is the same for every occurrence of one fault, the id is different each time. Errors in the browser are sent to `/api/browser-error`, and forms that could not be completed are logged with their step. Email addresses, tokens and invitation links are cut out of our lines. Next.js also prints the original error, so messages we write ourselves carry codes, never values.

The lines go to the host's log. Hosts keep logs for a limited time and send no alerts by themselves; a tracking service that does both is a later addition to `src/lib/log.ts`, once other people use the site.

## 11. Testing

| Level | Covers | Tool |
|---|---|---|
| Database | Isolation, permissions, provenance, locks | SQL tests on PGlite (Postgres compiled to run inside Node.js) on every change; isolation again on a real Supabase project |
| Unit | Form logic, calculations, formatting | Vitest |
| API | Contracts, errors, retries | Vitest against a Supabase development project |
| Web | Critical journeys in both languages, with accessibility checks and Arabic screenshots. Supabase is replaced by a stand-in (`tests/e2e/fake-supabase.mjs`): sign-in is imitated, data runs on PGlite with the real migrations and access rules | Playwright |
| Phone | Flight mode, killed app, full storage, wrong clock | Maestro, plus a manual run on the reference phone |
| Climate | Connector output against values computed independently from the same source file | pytest |
| AI | Evaluation set, invented-number check, hostile text | Own runner |

A module is not finished while any test of an earlier module fails.
