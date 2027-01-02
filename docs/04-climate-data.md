# 04 · Climate data design

Status: first part built on 1 January 2027, see section 8 · design of 22 December 2026

## 1. The rule and how it is enforced

No value is displayed without its source, place, period and method. Three layers enforce this:

1. **Database.** `climate.observations` has required references for all four. A row without them is rejected, and so are values outside physical limits, such as the fill value −999.
2. **Reading.** The interface, exports and AI tools read one view, `climate.observation_details`, in which the value and its provenance are the same row.
3. **Interface.** One component displays climate values and accepts only a complete record. There is no way to pass it a bare number.

Gaps are stored as gaps with a reason. Nothing is interpolated or estimated to fill a chart.

## 2. Sources

| | NASA POWER | CHIRPS v3 | ERA5-Land (CDS) | Sentinel-2 L2A |
|---|---|---|---|---|
| **Order** | 1st · Module 7 | 2nd · Module 7 | 3rd · Module 9 | 4th · Module 9 |
| **Used for** | Temperature, humidity, wind, solar | Rainfall, drought | Temperature, soil moisture | Vegetation and water at site scale |
| **Type** | Reanalysis and satellite, gridded | Satellite plus rain gauges, gridded | Reanalysis, gridded | Optical images |
| **Resolution** | About 0.5° (55 km); solar coarser | 0.05° (about 5 km) | 0.1° (about 9 km) | 10–20 m |
| **Period** | Daily from 1981 | From 1981, land only | Hourly from 1950 | About every 5 days |
| **Delay** | About 2–3 days; solar 5–7 days | Preliminary 2 days after each five-day period; final in the third week of the next month | Daily updates; delay to be measured | Cloud permitting |
| **Access** | Open JSON API, no key | Files by HTTPS, including cloud-optimised GeoTIFF | Queue; account and token | Catalogue plus statistics API; account |
| **Limits** | Not published; 20 parameters per point request; repeated requests for one place may be blocked | None published | One request at a time; abusive accounts disabled | 10,000 processing units and 10,000 requests a month, 300 a minute |
| **Licence** | Open, with acknowledgement and access date | CC BY 4.0 | CC BY | Free and open, with credit line |

Sources: [POWER daily API](https://power.larc.nasa.gov/docs/services/api/temporal/daily/) · [POWER referencing](https://power.larc.nasa.gov/docs/referencing/) · [CHIRPS3](https://www.chc.ucsb.edu/data/chirps3) · [ERA5-Land](https://cds.climate.copernicus.eu/datasets/reanalysis-era5-land?tab=overview) · [CDSE quotas](https://documentation.dataspace.copernicus.eu/Quotas.html). Revisit time and band resolution for Sentinel-2, and POWER delays, come from general knowledge or secondary pages and are to be confirmed when each connector is built.

**Why this order.** POWER is plain JSON and proves the whole chain, from fetch to citation, without raster tools. CHIRPS adds rasters and is the most useful dataset for Iraq. CDS is slow and access-restricted, so nothing important should wait for it. Sentinel-2 needs the most method work (clouds, seasons, crop type).

## 3. What users must not be allowed to misread

| Trap | Handling |
|---|---|
| A 55 km cell is not the weather at a farm | Resolution is shown beside the value, worded "grid estimate for the area" |
| CHIRPS daily values are five-day totals split by another model; the [provider](https://www.chc.ucsb.edu/data/chirps3) says dates are labels, not observation windows | We offer five-day, monthly and longer totals, and no daily CHIRPS rainfall |
| Preliminary CHIRPS changes when the final version arrives | Marked "preliminary"; the final value supersedes it and both are kept |
| Two sources disagree about rain | Both can be shown, each with its name; they are never averaged or mixed in one series |
| Greener satellite image taken as project impact | Vegetation change is shown with rainfall for the same period and labelled as an observation, not attribution |

## 4. How data flows

```mermaid
flowchart LR
  T["Schedule or new site"] --> J[("Job queue")]
  J --> F["Fetch<br/>one connector per source"]
  F --> R["Raw file kept<br/>hash recorded"]
  R --> C["Compute for each area<br/>named, versioned method"]
  C --> V{"Within limits?<br/>Enough coverage?"}
  V -- yes --> O[("Observations")]
  V -- no --> G["Gap with reason"]
```

**Fetched once, shared by all.** Data for Iraq is fetched centrally. Ten customers with sites in Basra cause one download. A user opening a page never triggers a provider request.

**Site privacy.** Requests to outside providers use the grid cell centre or the whole country, never a customer's exact coordinates. Sentinel-2 is the exception, because it needs the site outline; restricted sites are left out of it unless the project manager agrees.

**Rasters stay files.** At CHIRPS resolution Iraq has about 17,000 cells. Daily rows since 1981 would be about 280 million for one variable. We keep the files in storage and save only the computed series for governorates, districts and customer sites.

## 5. Adding a source

A connector is one Python class with four functions, and nothing else in the system changes:

| Function | Does |
|---|---|
| `plan(period, areas)` | Returns the smallest set of requests that covers the need |
| `fetch(request)` | Downloads to storage; returns hash, provider version and address without credentials |
| `observe(file, areas, method)` | Yields values with unit, coverage and finality |
| `health()` | Reports whether the source is reachable and how old the newest data is |

It also needs rows in `sources`, `datasets` and `indicators`, a method description in both languages, and a test that compares its output with a value computed independently from the same file. The sources in the brief are the first four; station data from Iraq's meteorological service, if access is granted, would be a fifth.

## 6. First indicators and methods

| Indicator | Source | Method | Notes |
|---|---|---|---|
| Rainfall total (mm) | CHIRPS v3 | Area-weighted mean of cell totals | Five-day, monthly, seasonal |
| Rainfall against normal (%) | CHIRPS v3 | Total ÷ 1991–2020 mean for the same months | Not shown where the normal is under 5 mm, common in Iraqi summers, because the percentage is meaningless |
| Standardised precipitation index, 3 and 12 months | CHIRPS v3 | WMO-recommended drought index, 1991–2020 reference | Dry-season months need care; method to be reviewed by a climatologist |
| Mean, maximum, minimum temperature (°C) | NASA POWER, later ERA5-Land | Cell value for the area | Known coarse bias in mountains |
| Hot days (count) | Same | Days with maximum above a stated threshold | Threshold is part of the method name |
| Vegetation index (NDVI) | Sentinel-2 L2A | Median of cloud-free pixels per month | Gap when under 60% of the area is clear |

The 5 mm and 60% limits are proposals. **A climatologist should approve all methods before Module 7 is released**; a partner university would be a natural reviewer.

## 7. Known open points

- Boundary data: licence, and whether it has 18 or 19 governorates.
- NASA asks to be told when its data is redistributed; send that notice before launch.
- CDS account in the organization's name with a corporate email address, as ECMWF recommends. Apply early.
- Confirm with CDSE that the free tier may support a commercial service.

## 8. What is built

Monthly values for project sites since 1991: rain, its 1991–2020 normal and the percentage of it from CHIRPS v3, and the mean, mean maximum and mean minimum temperature from NASA POWER. The page "Climate" of each project shows them as figures, charts, a table and a CSV file. `python -m climate.place` computes the same for any place from Mauritania to Iran without the site.

| Decided while building | Why |
|---|---|
| A GitHub workflow runs the worker once a week, instead of a server with a job queue | Costs nothing and suits monthly data. The queue can follow when a task cannot wait |
| The provider's files are not kept, only their fingerprint (SHA-256), address and date | The providers keep them, and the free database has no room. To be decided again before a report quotes a value |
| Only one region is read from each rain file: Iraq, or the whole of MENA as soon as a site lies outside Iraq | Small, and tells nothing about where sites are. Regions are listed in `services/worker/climate/regions.py`; another one is one line and a test. `CLIMATE_REGION=iraq` keeps an installation to Iraq |
| Temperature is asked for at the centre of the 0.5° × 0.625° cell | The same for all sites in it, and never a site's own coordinates |
| A month of temperature needs every day | The source is a model and has no gaps of its own |
| Rain needs data for 80% of an area | A proposal, for the specialist |
| Temperatures are "preliminary" for 90 days and then fetched again | NASA replaces recent months later and [advises](https://power.larc.nasa.gov/docs/methodology/data/sources/) ending analyses two months back; the third month is our margin |
| Preliminary rain is not used yet | The final version is enough for monthly values |

**Not built:** governorates and districts (the licence and version of boundaries are open), the drought index and hot days (their thresholds are for the specialist), climate layers on the map, a value quoted in a report.

The tables and their access rules were added to the staging project `climact-dev` on 1 January 2027 and looked at there.

**Tried against the real providers on 1 January 2027**, with `python -m climate.place` for Samawah, Erbil and Rabat, January 1991 to November 2026:

| Compared | Result |
|---|---|
| Monthly mean temperature, 1991–2025, with NASA's own monthly product | 420 months in each city; the largest difference is 0.05 °C, which is rounding |
| Rain of three months in each city, with the cell read from the whole file by another tool | The same |
| Normals, worked out again from the thirty totals | The same |
| Mean yearly rain 1991–2025, CHIRPS against NASA's model | Samawah 156 and 99 mm, Erbil 552 and 265, Rabat 488 and 446 |

The last line compares two estimates and does not say which one is nearer to the truth. In Iraq they differ widely, also in single months: January 2023 in Samawah has 2 mm in CHIRPS and 61 mm in NASA's model. Rain values should therefore not be quoted in a report before they are compared with a station.

The rain provider refuses requests that come too fast: four files at a time were refused after about fifty, one at a time were not. The program now asks for one file a second, waits when it is refused, and stops if that does not help. The next run goes on from there.

**The weekly worker ran from GitHub against the staging project on 2 January 2027** for its one trial site: 431 months of each of the six indicators, with no failed month. The same place computed separately with `climate.place` gives the same sums to within rounding. That run took 34 minutes, because each value was asked for and stored by itself; values are now stored in batches.

**Not tested:** the worker with many sites on a real project, and two weekly runs in a row with a month that changed. Its tests use files and answers made in the providers' format.
