# Climate worker

Fetches monthly rain (CHIRPS v3) and temperature (NASA POWER) and computes values for places. The methods, and what they cannot tell, are in [docs/04-climate-data.md](../../docs/04-climate-data.md).

Needs Python 3.12 or newer.

```
cd services/worker
pip install -r requirements.txt
```

## For one place, without Raqim

```
python -m climate.place --latitude 31.31 --longitude 45.28 --from 2015 --output samawah.csv
python -m climate.place --shape field.geojson --output field.csv
```

On GitHub, without installing anything: in your own copy of the repository, Actions > Climate values for a place > Run workflow.

It asks for one file a second, because the provider refuses faster requests, and so takes about ten minutes. It reads one rain file per month since 1991, because normal rainfall needs all thirty years of 1991–2020. For a place in Iraq only that part is downloaded, for others the region from Mauritania to Iran. Further regions are one line in `climate/regions.py`. Each row names its source, method, status and citation; a month without data is an empty value with the reason.

## For a Raqim site

```
CLIMATE_DATABASE_URL=postgresql://… python -m climate
```

Computes what is missing for every site and replaces preliminary values. The database role `raqim_worker` can read where sites are and write climate values, and nothing else. How to set it up and run it every week: [installation guide](../../docs/08-installation.md).

## Tests

```
pip install -r requirements-dev.txt
python -m pytest
```

They run on the real migrations (Node.js and `npm install` in the repository are needed) and use made-up values, so they need no connection to the providers.
