"""Monthly rain and temperature for any place from Mauritania to Iran, as a CSV file. Needs no Raqim site, database or account.

python -m climate.place --latitude 31.31 --longitude 45.28 --from 2015 --output samawah.csv
python -m climate.place --shape field.geojson --output field.csv
"""
import argparse
import csv
import json
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta

from shapely.geometry import Point, shape
from shapely.geometry.base import BaseGeometry

from . import chirps, power
from .grid import area_mean
from .months import FIRST, completed, last_day
from .normals import normal, percent
from .regions import REGIONS, region_for

HEADER = ['indicator', 'from', 'to', 'value', 'unit', 'why_no_value', 'status', 'kind', 'source', 'cell_size', 'method', 'fetched_on', 'citation', 'licence']


def rows_of(place: BaseGeometry, since: date, today: date, fetch=chirps.fetch, download=power.download) -> list[list]:
    """Each row carries its source and method. A month without data is a row without a value, never a zero."""
    rows = []
    months = completed(today)

    def add(indicator, month, value, missing, unit, status, rest):
        rows.append([indicator, month.isoformat(), last_day(month).isoformat(), '' if value is None else round(value, 1), unit, missing or '', status, *rest])

    region = region_for([place])

    def one_month(month):
        try:
            return fetch(month, region)
        except chirps.NotPublished:
            return None

    rain = {}
    with ThreadPoolExecutor(4) as pool:
        for number, (month, found) in enumerate(zip(months, pool.map(one_month, months)), 1):
            print(f'\rrain: {number} of {len(months)} months', end='', file=sys.stderr)
            if found:
                rain[month] = area_mean(found.values, found.grid.cells(place))[0]
            elif month < months[-1] - timedelta(days=62):
                raise RuntimeError(f'the rain file of {month:%Y-%m} is not there')
    print(file=sys.stderr)
    chirps_cited = ('estimated', 'CHIRPS v3.0', '0.05°')
    after = (today.isoformat(), 'Climate Hazards Center: CHIRPS3 Data Repository (2025), https://doi.org/10.15780/G2JQ0P', 'CC BY 4.0')
    for month, total in rain.items():
        if month < since:
            continue
        mean = normal(rain, month.month) or (None, 'insufficient_coverage')
        add('rainfall', month, total, None if total is not None else 'insufficient_coverage', 'mm', 'final', [*chirps_cited, 'area-weighted mean of monthly cell totals', *after])
        add('rainfall_normal', month, *mean, 'mm', 'final', [*chirps_cited, 'mean of the same month, 1991-2020', *after])
        add('rainfall_percent', month, *percent(total, mean), '%', 'final', [*chirps_cited, 'monthly total / 1991-2020 mean; none where the mean is under 5 mm', *after])

    centre = power.cell_centre(place.centroid.x, place.centroid.y)
    wanted = [month for month in months if month >= since]
    if wanted:
        daily = power.read(download(power.address_of(centre, wanted[0], last_day(wanted[-1]))))
        for month in wanted:
            last = last_day(month)
            recent = last > today - timedelta(days=power.PRELIMINARY_DAYS)
            for indicator, days in daily.values.items():
                value = power.month_mean(days, month, last)
                if value is None and recent:
                    continue
                add(indicator, month, value, None if value is not None else 'provider_fill_value', '°C', 'preliminary' if recent else 'final',
                    ['modelled', f'NASA POWER daily {daily.version}', '0.5° × 0.625°', f'mean of daily values of the cell at {centre[1]} N {centre[0]} E',
                     today.isoformat(), 'NASA Langley Research Center, POWER Project, funded through the NASA Earth Science Division, https://power.larc.nasa.gov/',
                     'open data, with acknowledgement'])
    return rows


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--latitude', type=float)
    parser.add_argument('--longitude', type=float)
    parser.add_argument('--shape', help='a GeoJSON file with one point or one area')
    parser.add_argument('--from', dest='since', type=int, default=FIRST.year, help='first year, 1991 at the earliest')
    parser.add_argument('--output', required=True)
    asked = parser.parse_args()
    if asked.shape:
        with open(asked.shape, encoding='utf-8') as file:
            found = json.load(file)
        if found['type'] == 'FeatureCollection':
            if len(found['features']) != 1:
                parser.error('the file must hold exactly one shape')
            found = found['features'][0]
        place = shape(found.get('geometry', found))
    elif asked.latitude is not None and asked.longitude is not None:
        place = Point(asked.longitude, asked.latitude)
    else:
        parser.error('give --latitude and --longitude, or --shape')
    if place.geom_type not in ('Point', 'Polygon', 'MultiPolygon') or not place.is_valid:
        parser.error('the shape must be a valid point or area')
    if not REGIONS[-1].covers(place):
        parser.error('this place is not covered yet; see climate/regions.py')
    rows = rows_of(place, date(max(asked.since, FIRST.year), 1, 1), date.today())
    with open(asked.output, 'w', encoding='utf-8-sig', newline='') as file:  # the mark lets Excel read it
        csv.writer(file).writerows([HEADER, *rows])
    print(f'{len(rows)} values written to {asked.output}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
