"""The whole worker on the real migrations, signed in with its own role. Values are made up here and stay here."""
import shutil
import subprocess
from datetime import date, timedelta
from pathlib import Path

import numpy as np
import psycopg
import pytest

from climate import chirps, power
from climate.__main__ import update_rain, update_temperature
from climate.store import Result, Store
from tests.test_numbers import answer

PORT = 5499
ADDRESS = f'postgresql://postgres@127.0.0.1:{PORT}/postgres?sslmode=disable'
TODAY = date(2021, 4, 10)


@pytest.fixture
def store():
    node = shutil.which('node')
    server = subprocess.Popen([node, str(Path(__file__).parent / 'serve.mjs'), str(PORT)], stdout=subprocess.PIPE, text=True)
    assert server.stdout.readline().strip() == 'ready'
    one = Store(ADDRESS, 'test')
    one.db.execute('set role raqim_worker')
    yield one
    one.db.close()
    server.terminate()
    server.wait()


def rain_of(month: date, region=None) -> chirps.Rain:
    """10 mm in 1991, 11 in 1992 …, the same everywhere; 2 mm in summer. February 2021 is not out yet."""
    if month >= date(2021, 2, 1):
        raise chirps.NotPublished
    amount = 2.0 if 6 <= month.month <= 9 else float(month.year - 1981)
    values = np.full((190, 230), amount)
    return chirps.Rain(chirps.Grid(38.0, 38.0, 0.05, 190, 230), values, 'a' * 64)


def read(store: Store, indicator: str, month: date):
    return store.db.execute(
        '''select value, missing_reason, finality from climate.observations
           where indicator_id = %s and period_start = %s and superseded_at is null order by area_id''', (indicator, month)).fetchall()


def test_rain_normals_and_percentages(store):
    assert len(store.targets()) == 4  # the archived one is left out
    assert update_rain(store, TODAY, rain_of, 'iraq')
    january = date(2021, 1, 1)
    # Three sites in Iraq. The mean of 10 … 39 is 24.5, and 2021 had 40.
    assert read(store, 'rainfall', january) == [(40.0, None, 'final')] * 3
    assert read(store, 'rainfall_normal', january) == [(24.5, None, 'final')] * 3
    assert read(store, 'rainfall_percent', january) == [(163.265, None, 'final')] * 3
    assert read(store, 'rainfall_percent', date(2020, 7, 1)) == [(None, 'normal_too_low', 'final')] * 3
    assert read(store, 'rainfall', date(2021, 2, 1)) == []

    # Another day with nothing new: nothing is fetched twice, nothing stored twice.
    before = store.db.execute('select count(*) from climate.observations').fetchone()
    asked = []
    assert update_rain(store, TODAY, lambda month, region: asked.append(month) or rain_of(month), 'iraq')
    assert asked == [date(2021, 2, 1)]
    assert store.db.execute('select count(*) from climate.observations').fetchone() == before


def test_a_refusal_ends_the_run_and_the_next_one_goes_on(store):
    asked = []

    def refuses(month, region):
        asked.append(month)
        if month >= date(1995, 3, 1):
            raise chirps.Refused
        return rain_of(month)
    assert not update_rain(store, TODAY, refuses, 'iraq')
    assert asked[-1] == date(1995, 3, 1)  # no further month is asked for
    assert read(store, 'rainfall', date(1995, 2, 1)) != []
    asked.clear()
    assert update_rain(store, TODAY, lambda month, region: asked.append(month) or rain_of(month), 'iraq')
    assert asked[0] == date(1995, 3, 1)


def test_a_failed_month_is_recorded_and_fetched_later(store):
    def broken(month, region):
        if month == date(2005, 1, 1):
            raise TimeoutError
        return rain_of(month)
    assert not update_rain(store, TODAY, broken, 'iraq')
    assert read(store, 'rainfall', date(2005, 1, 1)) == []
    assert read(store, 'rainfall_normal', date(2021, 1, 1)) == []  # no normal from twenty-nine years
    assert store.db.execute("select error from climate.ingestion_runs where status = 'failed'").fetchall() == [('TimeoutError',)]
    assert update_rain(store, TODAY, rain_of, 'iraq')
    assert read(store, 'rainfall_normal', date(2021, 1, 1)) == [(24.5, None, 'final')] * 3


def days(first: date, last: date, value: float) -> dict[str, float]:
    return {f'{first + timedelta(days=n):%Y%m%d}': value for n in range((last - first).days + 1)}


def test_preliminary_temperatures_are_replaced_and_kept(store):
    asked = []

    def first(address):
        asked.append(address)
        return answer(days(date(1991, 1, 1), date(2021, 3, 29), 21.5) | {'20210330': -999.0, '20210331': -999.0})
    assert update_temperature(store, TODAY, first, 0)
    assert len(asked) == 3  # two sites share a cell
    assert all('45.28' not in one and '31.31' not in one for one in asked)
    assert read(store, 'temperature_mean', date(2020, 12, 1)) == [(21.5, None, 'final')] * 4
    assert read(store, 'temperature_mean', date(2021, 2, 1)) == [(21.5, None, 'preliminary')] * 4
    assert read(store, 'temperature_mean', date(2021, 3, 1)) == []  # its last days are not out yet

    asked.clear()

    def later(address):
        asked.append(address)
        return answer(days(date(2021, 1, 1), date(2021, 7, 31), 22.0))
    assert update_temperature(store, date(2021, 8, 1), later, 0)
    assert all('start=20210101' in one for one in asked)  # only what may have changed
    assert read(store, 'temperature_mean', date(2021, 2, 1)) == [(22.0, None, 'final')] * 4
    kept = store.db.execute("select value, superseded_at is not null from climate.observations where indicator_id = 'temperature_mean' and period_start = '2021-02-01' and value = 21.5").fetchall()
    assert kept == [(21.5, True)] * 4


def test_many_values_need_few_questions(store):
    """The database can be far away: the number of questions must not grow with the number of values."""
    asked = []
    execute = store.db.execute
    areas = list(store.targets())[:1]
    months = [date(year, month, 1) for year in range(1991, 2021) for month in range(1, 13)]
    results = [Result(areas[0], 'rainfall', month, 1.0, None, 1.0, 'final', 'rain_area_mean') for month in months]
    run = store.run('chirps', 'test', 'a' * 64, '3.0')
    store.db.execute = lambda *given, **more: asked.append(given[0]) or execute(*given, **more)
    try:
        assert store.save('chirps', {run: results}) == 360
        assert len(asked) <= 4
        assert store.save('chirps', {run: results}) == 0
        changed = [Result(areas[0], 'rainfall', months[0], 2.0, None, 1.0, 'final', 'rain_area_mean'), *results[1:]]
        assert store.save('chirps', {run: changed}) == 1
        assert store.save('chirps', {}) == 0
    finally:
        store.db.execute = execute
    assert read(store, 'rainfall', months[0]) == [(2.0, None, 'final')]
    kept = store.db.execute("select value from climate.observations where period_start = '1991-01-01' and superseded_at is not null").fetchall()
    assert [float(value) for value, in kept] == [1.0]
