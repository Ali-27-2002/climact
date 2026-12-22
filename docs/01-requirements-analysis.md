# 01 · Requirements analysis and risks

Status: draft for approval · 22 December 2026

## 1. What the brief asks for, in one paragraph

An NGO, university or public institution in Iraq runs a climate project. Its field staff collect data with poor connectivity, its MEAL officer turns that data into verified indicators, and its manager reports to a funder. CLIMACT joins those steps and adds climate context (rainfall, temperature, vegetation) for the same places and periods. The product's value is the **unbroken chain from a figure in a report back to its evidence**. Each separate piece already exists elsewhere: KoboToolbox collects forms, and spreadsheets hold indicators.

This leads to the main product rule: when a feature does not strengthen that chain, it waits.

## 2. Findings that change the plan

Checked against primary sources on 22 December 2026 unless marked otherwise.

| # | Finding | Consequence |
|---|---|---|
| F1 | **CHIRPS v2 production ends after December 2026**; users are told to move to v3. v3 is CC BY 4.0, 0.05°, 60°N–60°S, 1981 to near-present. [CHC](https://www.chc.ucsb.edu/data/chirps), [CHIRPS3](https://www.chc.ucsb.edu/data/chirps3) | Build on CHIRPS **v3** only. Datasets are versioned in the schema because this will happen again. |
| F2 | **The Climate Data Store now restricts automated use.** It asks for requests one at a time, not in parallel or large batches, and suspends or disables accounts it flags. Thresholds are not published. [ECMWF notice](https://forum.ecmwf.int/t/data-stores-service-protection-measures-affecting-data-downloads-and-account-access-cds-ads-ewds-ecds/15481) | One account, one request in flight, data cached centrally for all customers. Never fetch from CDS because a user opened a page. CDS comes third, not first. |
| F3 | **Supabase has no Middle East region.** The nearest listed options are in Europe (Frankfurt, Zurich) or Mumbai. [Regions](https://supabase.com/docs/guides/platform/regions) | Customer data would sit in the EU. Government bodies may refuse this; it must be settled before selling to them (Q4). |
| F4 | **Claude is available in Iraq but not across MENA.** Iraq, Egypt, Jordan, Lebanon, Palestine, the Gulf states, Morocco, Algeria and Tunisia are listed. Iran, Libya, Sudan, Syria and Yemen are not. [Supported regions](https://platform.claude.com/docs/en/api/supported-regions) | AI is an optional layer. Every workflow, including reports, must work with AI switched off. |
| F5 | **Iraq still orders exam-day internet shutdowns**, usually 6:00–7:30 in the morning in 2026, which is when field teams set out. [Internet Society Pulse](https://pulse.internetsociety.org/en/shutdowns/exams-shutdown-iraq-24-may-2026/) | Offline is the normal case. Collectors prepare the day before, and the app must start and work with no network at all. |
| F6 | **Vercel and TypeScript cannot cover raster processing.** CHIRPS, ERA5-Land and Sentinel-2 arrive as GeoTIFF, NetCDF and GRIB. | The stack needs one addition: a small Python worker in a container. It starts in Module 6, where it prints the PDF reports, and gains the climate connectors in Module 7. |
| F7 | **"MEAL/MRV" is two different products.** MEAL tracks results against targets. MRV of emissions needs a recognised quantification method, emission factors and usually an external verifier. | Build MEAL with audit-grade evidence. Leave greenhouse-gas quantification out until a method is chosen (Q3). |
| F8 | **Iraq has no enacted general data protection law** (secondary sources; not confirmed with counsel). International NGOs bring GDPR-type duties and donor rules regardless. | Design to GDPR-level practice. Get local legal advice before the first public-sector contract. |

## 3. Missing requirements

Each has a proposed default, which stands unless you object.

| Gap | Proposed default |
|---|---|
| **Kurdish.** It is Iraq's second official language and essential in the Kurdistan Region. | Ship Arabic and English first. No text, layout or schema may assume only two languages; Sorani (also right-to-left) is the next locale. |
| **People at risk.** Site coordinates and respondent data can endanger staff and communities. | Sites can be marked *restricted*. Personal data fields are flagged in forms and excluded from exports, AI and viewers by default. |
| **Wrong or jammed GPS** | Record accuracy and source (satellite / manual / none) with every point. Never silently invent or move a location. |
| **Existing data in KoboToolbox and Excel** | CSV import in Module 3; XLSForm import right after the first pilot (Q2). |
| **Billing.** Stripe availability for Iraqi companies is unconfirmed, and NGOs usually pay by invoice. | Plans and limits set by an operator, with manual invoicing. No payment integration in version 1. |
| **Email delivery** is not in the stack. | One transactional provider behind a small interface, chosen in Module 1. |
| **Data retention and exit** | An organization can export everything it owns. Deletion is a documented, two-step operation. |
| **Accessibility** | WCAG 2.1 AA on the web application. |
| **Administrative boundaries** differ by source (18 or 19 governorates, Halabja) and are politically sensitive. | Use the OCHA common dataset, show its source and version, and print a neutral boundary disclaimer. Its licence could not be confirmed (HDX refused the request) and must be checked before Module 7. |

## 4. Risk register

Likelihood and impact: H high, M medium, L low.

| ID | Risk | L | I | Response | Decided or tested in |
|---|---|---|---|---|---|
| R1 | One organization sees another's data | L | H | Row-level security on every table, foreign keys that cannot cross tenants, and an automated test that sweeps every table | Module 1, then every module |
| R2 | Field data lost on a device | M | H | Data leaves the outbox only after the server confirms it; retries are idempotent; no logout or reset while unsent data exists | Module 4 |
| R3 | A displayed or AI-written number is wrong or untraceable | M | H | Provenance enforced by the database; the language model never types figures, the server inserts them | Modules 6, 7, 8 |
| R4 | A coarse grid is read as a site measurement (one NASA POWER cell is about 55 km wide) | H | M | Resolution shown beside every value; labelled "grid estimate", never "measured at" | Module 7 |
| R5 | Climate provider changes, throttles or blocks | H | M | Shared cache, versioned datasets, connector interface, visible data age | Module 7 |
| R6 | Organizations stay with free KoboToolbox | H | H | Do not compete on forms. Prove the evidence chain with a pilot; import from Kobo | Q2, pilot after Module 4 |
| R7 | Scope too large for the team | H | H | Nine gated modules; each is usable alone; pilot before building climate features | Roadmap |
| R8 | AI cost exceeds subscription income | M | M | Budget per organization enforced before each call; usage logged per call | Module 8 |
| R9 | Personal data sent to the AI provider | M | H | Opt-in per organization; tools return aggregates only; flagged fields never leave | Module 8 |
| R10 | Text in a form or document manipulates the AI | M | M | AI tools are read-only, run with the user's own permissions and have no internet access | Module 8 |
| R11 | EU hosting rejected by a public institution | M | H | Everything runs on standard Postgres and containers, so self-hosting stays possible; ask early | Q4 |
| R12 | Broken Arabic in PDF, maps or charts | H | M | Render PDF with a real browser engine; Arabic screenshots are part of the acceptance tests | Modules 1, 6, 7 |
| R13 | Platform vulnerabilities (Next.js scheduled a security release for 15 December 2026 with eight high-severity fixes) | H | M | Automated dependency updates; security patches applied before feature work | Module 1 onward |
| R14 | Lost, seized or shared phone | M | H | Encrypted local database, short offline window, remote session revocation | Module 4 |

## 5. Questions only you can answer

None of them blocks Module 1. The third column shows when each becomes blocking.

| # | Question | Needed before | My recommendation |
|---|---|---|---|
| Q1 | Who builds this with you, and who will operate it? | Any delivery dates | Dates in the roadmap stay open until this is known. |
| Q2 | Replace KoboToolbox, or connect to it? | Module 3 | Build a simple native collector as you asked, and import Kobo forms and data. Do not chase Kobo's full feature list. **Followed since Module 3 was approved on 22 December 2026.** |
| Q3 | Does "MRV" include calculating greenhouse-gas reductions? If so, under which standard? | Module 5 | Not in version 1. |
| Q4 | Is hosting in the EU acceptable to your first customers? | First real customer data | Frankfurt. Ask the first two target customers now, in writing. |
| Q5 | Which organization will pilot this, on which project? | Module 3 | One NGO with 5–20 field staff and a donor report due within the pilot period. |

## 6. What could not be verified

- NASA POWER publishes no numeric request limit, and warns that repeated requests for the same location may be blocked.
- KoboToolbox prices and quotas (the pricing page refused the request). Community posts mention 5,000 submissions a month on the free plan.
- Whether the free Copernicus Data Space tier may back a commercial service. Sentinel data itself is free and open; the portal terms are unclear, so ask CDSE before Module 9.
- Licence of the OCHA Iraq boundaries.
