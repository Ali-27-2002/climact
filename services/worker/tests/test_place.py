"""The command for one place. Values are made up here and stay here."""
from datetime import date

import pytest
from shapely.geometry import Point

from climate import chirps
from climate.place import HEADER, rows_of
from tests.test_update import TODAY, days, rain_of
from tests.test_numbers import answer


def test_every_row_has_its_source():
    found = rows_of(Point(45.28, 31.31), date(2020, 1, 1), TODAY, rain_of, lambda _: answer(days(date(2020, 1, 1), date(2021, 3, 31), 21.5)))
    rows = [dict(zip(HEADER, row, strict=True)) for row in found]
    january = {row['indicator']: row for row in rows if row['from'] == '2021-01-01'}
    assert (january['rainfall']['value'], january['rainfall_normal']['value'], january['rainfall_percent']['value']) == (40.0, 24.5, 163.3)
    assert january['temperature_mean']['status'] == 'preliminary'
    for row in rows:
        assert all(row[key] for key in HEADER if key not in ('value', 'why_no_value'))
        assert (row['value'] == '') == (row['why_no_value'] != '')
    assert {row['why_no_value'] for row in rows if row['from'] == '2020-07-01'} == {'', 'normal_too_low'}


def test_a_missing_old_month_stops_it():
    def hole(month, region):
        if month == date(2000, 5, 1):
            raise chirps.NotPublished
        return rain_of(month)
    with pytest.raises(RuntimeError, match='2000-05'):
        rows_of(Point(45.28, 31.31), date(2020, 1, 1), TODAY, hole, lambda _: b'')
