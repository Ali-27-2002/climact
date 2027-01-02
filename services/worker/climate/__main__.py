"""python -m climate: brings the values of every site up to date."""
import os
import sys
import time
from datetime import date, timedelta

from . import chirps, power
from .grid import area_mean
from .months import completed, last_day
from .normals import normal, percent
from .regions import region_for
from .store import NoConnection, Result, Store


def log(text: str) -> None:
    # The log of the build is public: counts and months only, never a place.
    print(text, flush=True)


def update_rain(store: Store, today: date, fetch=chirps.fetch, most: str = 'mena') -> bool:
    everywhere = store.targets()
    region = region_for(list(everywhere.values()), most)
    places = {area: place for area, place in everywhere.items() if region.covers(place)}
    log(f'rain: reading the region "{region.code}"')
    if len(places) < len(everywhere):
        log(f'rain: {len(everywhere) - len(places)} sites lie outside it and have no values')
    stored = store.current(list(places), 'rainfall')
    months = completed(today)
    fine = True
    for month in months:
        wanted = [area for area in places if month not in stored[area]]
        if not wanted:
            continue
        address = chirps.ADDRESS.format(month)
        try:
            rain = fetch(month, region)
        except chirps.NotPublished:
            # The final version of a month appears in the third week of the next one.
            if month < months[-1] - timedelta(days=62):
                log(f'rain {month:%Y-%m}: not found')
                fine = False
                continue
            log(f'rain {month:%Y-%m}: not published yet')
            break
        except chirps.Refused as error:
            store.failed('chirps', address, error)
            log(f'rain {month:%Y-%m}: the provider refuses further requests; the next run goes on from here')
            fine = False
            break
        except Exception as error:
            store.failed('chirps', address, error)
            log(f'rain {month:%Y-%m}: failed, {type(error).__name__}')
            fine = False
            continue
        results = []
        for area in wanted:
            value, covered = area_mean(rain.values, rain.grid.cells(places[area]))
            results.append(Result(area, 'rainfall', month, value, None if value is not None else 'insufficient_coverage', covered, 'final', 'rain_area_mean'))
        log(f'rain {month:%Y-%m}: {store.save("chirps", store.run("chirps", address, rain.sha256, "3.0"), results)} values')

    rain_now = store.current(list(places), 'rainfall')
    compared = store.current(list(places), 'rainfall_percent')
    by_run: dict[str, list[Result]] = {}
    for area, rows in rain_now.items():
        totals = {month: value for month, (value, _, _) in rows.items()}
        means = {number: normal(totals, number) for number in range(1, 13)}
        for month, (total, finality, run) in rows.items():
            mean = means[month.month]
            if mean is None or month in compared[area]:
                continue
            ratio = percent(total, mean)
            by_run.setdefault(run, []).extend([
                Result(area, 'rainfall_normal', month, *mean, None, finality, 'rain_normal_1991_2020'),
                Result(area, 'rainfall_percent', month, *ratio, None, finality, 'rain_percent_1991_2020'),
            ])
    for run, results in by_run.items():
        store.save('chirps', run, results)
    return fine


def update_temperature(store: Store, today: date, download=power.download, pause: float = 2) -> bool:
    places = store.targets()
    cells: dict[tuple[float, float], list[str]] = {}
    for area, place in places.items():
        cells.setdefault(power.cell_centre(place.centroid.x, place.centroid.y), []).append(area)
    stored = store.current(list(places), 'temperature_mean')
    months = completed(today)
    still_changing = today - timedelta(days=power.PRELIMINARY_DAYS)
    fine = True
    for number, (centre, areas) in enumerate(cells.items()):
        # Months that are missing for a site here, and those NASA may have replaced since.
        wanted = [month for month in months if any(stored[area].get(month, (None, 'preliminary'))[1] != 'final' for area in areas)]
        if not wanted:
            continue
        if number:
            time.sleep(pause)
        address = power.address_of(centre, wanted[0], last_day(months[-1]))
        try:
            daily = power.read(download(address))
        except Exception as error:
            store.failed('nasa_power', address, error)
            log(f'temperature: a cell failed, {type(error).__name__}')
            fine = False
            continue
        results = []
        for month in wanted:
            last = last_day(month)
            recent = last > still_changing
            for indicator, days in daily.values.items():
                value = power.month_mean(days, month, last)
                if value is None and recent:
                    continue  # its last days are not out yet
                results += [Result(area, indicator, month, value, None if value is not None else 'provider_fill_value', None,
                                   'preliminary' if recent else 'final', 'cell_month_mean') for area in areas]
        run = store.run('nasa_power', address, daily.sha256, daily.version)
        log(f'temperature, cell {number + 1} of {len(cells)}: {store.save("nasa_power", run, results)} values')
    return fine


def main() -> int:
    try:
        store = Store(os.environ['CLIMATE_DATABASE_URL'], os.environ.get('GITHUB_SHA', 'local'))
    except NoConnection as error:
        log(f'not connected: {error}')
        return 1
    today = date.today()
    done = [update_temperature(store, today), update_rain(store, today, most=os.environ.get('CLIMATE_REGION') or 'mena')]
    return 0 if all(done) else 1


if __name__ == '__main__':
    sys.exit(main())
