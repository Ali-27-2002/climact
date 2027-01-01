"""The arithmetic, against values worked out another way."""
import json
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread

import numpy as np
import pytest
import rasterio
import shapely
from rasterio.transform import from_origin
from shapely.geometry import Point, Polygon

from climate import chirps, power
from climate.grid import Grid, area_mean
from climate.months import completed, last_day
from climate.normals import normal, percent
from climate.regions import REGIONS, region_for

GRID = Grid(west=44.0, north=34.0, size=0.05, rows=40, columns=40)


def test_a_point_takes_the_cell_it_lies_in():
    assert GRID.cells(Point(44.07, 33.96)) == [(0, 1, 1.0)]
    with pytest.raises(ValueError):
        GRID.cells(Point(43.9, 33.9))


def test_an_area_is_weighted_by_overlap():
    # Worked out by hand: 3/4 of the field lies in the left cell, 1/4 in the right one.
    field = Polygon([(44.02, 33.96), (44.06, 33.96), (44.06, 33.99), (44.02, 33.99)])
    values = np.full((40, 40), np.nan)
    values[0, 0], values[0, 1] = 10.0, 30.0
    mean, covered = area_mean(values, GRID.cells(field))
    assert mean == pytest.approx(15.0)
    assert covered == pytest.approx(1)


def test_an_odd_shape_agrees_with_counting_points():
    shape = Polygon([(44.11, 33.2), (44.9, 33.31), (45.3, 33.02), (44.7, 32.6), (44.4, 32.91)])
    values = np.random.default_rng(7).gamma(2, 20, (40, 40))
    west, south, east, north = shape.bounds
    lon, lat = (one.ravel() for one in np.meshgrid(*(low + (np.arange(3001) + 0.5) / 3001 * (high - low) for low, high in ((west, east), (south, north)))))
    inside = shapely.contains_xy(shape, lon, lat)
    lon, lat = lon[inside], lat[inside]
    picked = values[((34 - lat) / 0.05).astype(int), ((lon - 44) / 0.05).astype(int)]
    counted = np.average(picked, weights=np.cos(np.radians(lat)))
    assert area_mean(values, GRID.cells(shape))[0] == pytest.approx(counted, rel=0.0005)


def test_too_little_data_is_a_gap():
    field = Polygon([(44.0, 33.95), (44.10, 33.95), (44.10, 34.0), (44.0, 34.0)])
    values = np.full((40, 40), np.nan)
    values[0, 0] = 12.0
    mean, covered = area_mean(values, GRID.cells(field))
    assert mean is None and covered == pytest.approx(0.5)


def write(path, values, nodata=None):
    with rasterio.open(path, 'w', driver='GTiff', width=7200, height=2400, count=1, dtype='float32', crs='EPSG:4326',
                       transform=from_origin(-180, 60, 0.05, 0.05), nodata=nodata) as file:
        file.write(values.astype('float32'), 1)


def test_a_rain_file_is_read_at_the_right_place(tmp_path):
    # A world in which each cell holds its own number: latitude and longitude of its centre, packed together.
    rows, columns = np.mgrid[0:2400, 0:7200]
    world = columns / 10 + rows / 2400
    world[440, 5000] = -9999  # no mark in the header, as in the provider's files
    write(tmp_path / 'chirps-v3.0.2024.01.tif', world)
    rain = chirps.fetch(date(2024, 1, 1), address=str(tmp_path / 'chirps-v3.0.{:%Y.%m}.tif'))
    assert (rain.grid.west, rain.grid.north) == (pytest.approx(38), pytest.approx(38))
    assert rain.values.shape == (190, 230)
    # Samawah, 45.28 E 31.31 N: column (45.28+180)/0.05 = 4505, row (60-31.31)/0.05 = 573
    assert area_mean(rain.values, rain.grid.cells(Point(45.28, 31.31)))[0] == pytest.approx(450.5 + 573 / 2400, abs=1e-3)
    assert int(np.isnan(rain.values).sum()) == 0
    # The same place through the larger window, and one only that window holds: Amman, 35.93 E 31.95 N.
    wide = chirps.fetch(date(2024, 1, 1), REGIONS[-1], str(tmp_path / 'chirps-v3.0.{:%Y.%m}.tif'))
    assert area_mean(wide.values, wide.grid.cells(Point(45.28, 31.31)))[0] == pytest.approx(450.5 + 573 / 2400, abs=1e-3)
    assert area_mean(wide.values, wide.grid.cells(Point(35.93, 31.95)))[0] == pytest.approx(431.8 + 560 / 2400, abs=0.11)
    world[573, 4505] = -9999
    write(tmp_path / 'chirps-v3.0.2024.02.tif', world)
    rain = chirps.fetch(date(2024, 2, 1), address=str(tmp_path / 'chirps-v3.0.{:%Y.%m}.tif'))
    assert area_mean(rain.values, rain.grid.cells(Point(45.28, 31.31))) == (None, 0)


def test_a_month_that_is_not_there_is_told_apart(tmp_path):
    with pytest.raises(chirps.NotPublished):
        chirps.fetch(date(2030, 1, 1), address=str(tmp_path / '{:%Y.%m}.tif'))


class Provider(BaseHTTPRequestHandler):
    """Gives parts of files, and refuses the first requests, like the real one when it is asked too fast."""
    folder, refusals, asked = None, 0, 0

    def do_HEAD(self):
        self.answer(body=False)

    def do_GET(self):
        self.answer(body=True)

    def answer(self, body):
        Provider.asked += 1
        if Provider.refusals > 0:
            Provider.refusals -= 1
            return self.send_error(403)
        file = Provider.folder / self.path[1:]
        if not file.exists():
            return self.send_error(404)
        data = file.read_bytes()
        first, last = 0, len(data) - 1
        if part := self.headers.get('Range'):
            first, last = int(part[6:].split('-')[0]), min(int(part.split('-')[1] or last), last)
            self.send_response(206)
            self.send_header('Content-Range', f'bytes {first}-{last}/{len(data)}')
        else:
            self.send_response(200)
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(last - first + 1))
        self.end_headers()
        if body:
            self.wfile.write(data[first:last + 1])

    def log_message(self, *_):
        pass


@pytest.fixture
def provider(tmp_path, monkeypatch):
    monkeypatch.setenv('no_proxy', '127.0.0.1')
    monkeypatch.setenv('NO_PROXY', '127.0.0.1')
    write(tmp_path / '2024.01.tif', np.full((2400, 7200), 7.0))
    Provider.folder, Provider.refusals, Provider.asked = tmp_path, 0, 0
    server = ThreadingHTTPServer(('127.0.0.1', 0), Provider)
    Thread(target=server.serve_forever, daemon=True).start()
    yield f'http://127.0.0.1:{server.server_port}/{{:%Y.%m}}.tif'
    server.shutdown()


def test_a_refusal_is_waited_out(provider):
    Provider.refusals = 3
    slept = []

    def sleep(seconds):
        slept.append(seconds)
        if seconds > chirps.PAUSE:
            Provider.refusals = 0
    rain = chirps.fetch(date(2024, 1, 1), address=provider, sleep=sleep)
    assert set(rain.values.ravel()) == {7.0}
    assert slept == [1, 60, 1]


def test_it_stops_asking_when_refused_again_and_again(provider):
    Provider.refusals = 10 ** 6
    slept = []
    with pytest.raises(chirps.Refused):
        chirps.fetch(date(2024, 1, 1), address=provider, sleep=slept.append)
    assert slept == [1, 60, 1, 300, 1]
    assert Provider.asked < 20
    Provider.refusals = 0
    with pytest.raises(chirps.NotPublished):
        chirps.fetch(date(2030, 1, 1), address=provider, sleep=slept.append)


def test_requests_name_the_cell_and_not_the_site():
    assert power.cell_centre(45.28, 31.31) == (45.0, 31.5)
    assert power.cell_centre(45.32, 31.24) == (45.625, 31.0)
    address = power.address_of((45.0, 31.5), date(2026, 1, 1), date(2026, 1, 31))
    assert 'longitude=45.0&latitude=31.5' in address and 'start=20260101&end=20260131' in address


def answer(days: dict[str, float], units='C') -> bytes:
    return json.dumps({
        'header': {'fill_value': -999.0, 'api': {'version': 'v2.10.0', 'name': 'POWER Daily API'}},
        'parameters': {name: {'units': units} for name in power.PARAMETERS},
        'properties': {'parameter': {name: days for name in power.PARAMETERS}},
    }).encode()


def test_a_month_of_days():
    daily = power.read(answer({f'202602{day:02}': float(day) for day in range(1, 29)}))
    month = date(2026, 2, 1)
    assert power.month_mean(daily.values['temperature_max'], month, last_day(month)) == 14.5
    assert daily.version == 'v2.10.0'


def test_one_missing_day_leaves_a_gap():
    days = {f'202602{day:02}': 20.0 for day in range(1, 29)}
    month = date(2026, 2, 1)
    for broken in ({**days, '20260210': -999.0}, {day: value for day, value in days.items() if day != '20260228'}):
        assert power.month_mean(power.read(answer(broken)).values['temperature_mean'], month, last_day(month)) is None


def test_other_units_are_refused():
    with pytest.raises(ValueError):
        power.read(answer({'20260101': 300.0}, 'K'))


def test_normals():
    rain = {date(year, 1, 1): float(year - 1990) for year in range(1991, 2021)}  # 1 … 30, mean 15.5
    assert normal(rain, 1) == (15.5, None)
    assert percent(31.0, (15.5, None)) == (pytest.approx(200), None)
    assert percent(3.0, (4.9, None)) == (None, 'normal_too_low')
    assert percent(None, (15.5, None)) == (None, 'insufficient_coverage')
    assert normal({**rain, date(1995, 1, 1): None}, 1) == (None, 'insufficient_coverage')
    del rain[date(2001, 1, 1)]
    assert normal(rain, 1) is None  # not fetched yet, which is not a gap


def test_only_months_that_are_over():
    assert completed(date(1991, 3, 31))[-1] == date(1991, 2, 1)
    assert completed(date(1991, 4, 1))[-1] == date(1991, 3, 1)


def test_the_smallest_region_that_holds_every_place():
    samawah, erbil, amman, nouakchott, mogadishu, paris = Point(45.28, 31.31), Point(44.01, 36.19), Point(35.93, 31.95), Point(-15.98, 18.08), Point(45.34, 2.04), Point(2.35, 48.86)
    assert region_for([samawah, erbil]).code == 'iraq'
    assert region_for([samawah, amman]).code == 'mena'
    assert region_for([samawah, amman], 'iraq').code == 'iraq'
    for place in (nouakchott, mogadishu):
        assert region_for([place]).covers(place)
    assert not region_for([paris]).covers(paris)
