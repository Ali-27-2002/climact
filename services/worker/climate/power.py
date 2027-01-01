"""Daily temperature from NASA POWER. https://power.larc.nasa.gov/docs/services/api/temporal/daily/"""
import json
from dataclasses import dataclass
from datetime import date, timedelta
from hashlib import sha256
from math import floor
from urllib.parse import urlencode
from urllib.request import Request, urlopen

ADDRESS = 'https://power.larc.nasa.gov/api/temporal/daily/point'
PARAMETERS = {'T2M': 'temperature_mean', 'T2M_MAX': 'temperature_max', 'T2M_MIN': 'temperature_min'}
# NASA replaces its first version of recent months and advises against using the last two for climate analysis.
# https://power.larc.nasa.gov/docs/methodology/data/sources/
PRELIMINARY_DAYS = 90


@dataclass(frozen=True)
class Daily:
    values: dict[str, dict[date, float | None]]  # indicator -> day -> °C
    version: str
    sha256: str


def cell_centre(longitude: float, latitude: float) -> tuple[float, float]:
    """The centre of the 0.625° x 0.5° cell, so that a request never holds a site's own coordinates."""
    return floor(longitude / 0.625 + 0.5) * 0.625, floor(latitude / 0.5 + 0.5) * 0.5


def address_of(centre: tuple[float, float], first: date, last: date) -> str:
    return f'{ADDRESS}?' + urlencode({
        'parameters': ','.join(PARAMETERS), 'community': 'AG', 'longitude': centre[0], 'latitude': centre[1],
        'start': f'{first:%Y%m%d}', 'end': f'{last:%Y%m%d}', 'format': 'JSON', 'time-standard': 'LST',
    }, safe=',')


def download(address: str) -> bytes:
    with urlopen(Request(address, headers={'User-Agent': 'CLIMACT (github.com/ali-almohsen/climact)'}), timeout=300) as answer:
        return answer.read()


def read(raw: bytes) -> Daily:
    answer = json.loads(raw)
    fill = float(answer['header']['fill_value'])
    values = {}
    for parameter, indicator in PARAMETERS.items():
        if answer['parameters'][parameter]['units'] != 'C':
            raise ValueError(f'{parameter} is not in °C')
        values[indicator] = {
            date(int(day[:4]), int(day[4:6]), int(day[6:])): None if float(value) == fill else float(value)
            for day, value in answer['properties']['parameter'][parameter].items()
        }
    return Daily(values, str(answer['header']['api']['version']), sha256(raw).hexdigest())


def month_mean(days: dict[date, float | None], month: date, last: date) -> float | None:
    """Undefined if any day is missing. Nothing is filled in."""
    found = [days.get(month + timedelta(days=n)) for n in range((last - month).days + 1)]
    return None if None in found else sum(found) / len(found)
