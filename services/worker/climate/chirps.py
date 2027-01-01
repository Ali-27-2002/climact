"""CHIRPS v3.0 monthly rainfall, final version. https://www.chc.ucsb.edu/data/chirps3"""
import time
from dataclasses import dataclass
from datetime import date
from hashlib import sha256

import numpy as np
import rasterio
from rasterio.errors import RasterioIOError
from rasterio.windows import from_bounds

from .grid import Grid
from .regions import REGIONS, Region

ADDRESS = 'https://data.chc.ucsb.edu/products/CHIRPS/v3.0/monthly/global/tifs/chirps-v3.0.{:%Y.%m}.tif'
# The provider answers 403 and then keeps connections hanging when files are asked for too fast, seen on 1 January 2027:
# four at a time were refused after fifty files, one at a time were not. So: one at a time, with a pause.
PAUSE = 1
WAITS = (60, 300)  # seconds before asking again after a refusal

@dataclass(frozen=True)
class Rain:
    grid: Grid
    values: np.ndarray  # mm, NaN where there is no data
    sha256: str


class NotPublished(Exception):
    pass


class Refused(Exception):
    """The provider does not want more requests now. Asking for the next file would make it worse."""


def fetch(month: date, region: Region = REGIONS[0], address: str = ADDRESS, sleep=time.sleep) -> Rain:
    for wait in (*WAITS, None):
        if address.startswith('http'):
            sleep(PAUSE)
        try:
            return read(month, region, address)
        except Refused:
            if wait is None:
                raise
            sleep(wait)


def read(month: date, region: Region, address: str) -> Rain:
    where = address.format(month)
    online = where.startswith('http')
    source = f'/vsicurl/{where}' if online else where
    # Without NON_CACHED a refusal would be remembered, and asking again would change nothing.
    options = dict(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',
                   CPL_VSIL_CURL_NON_CACHED=source, GDAL_HTTP_MAX_RETRY='1', GDAL_HTTP_RETRY_DELAY='5',
                   GDAL_HTTP_CONNECTTIMEOUT='20', GDAL_HTTP_TIMEOUT='60')
    try:
        with rasterio.Env(**options), rasterio.open(source) as file:
            step = file.transform
            if file.count != 1 or step.b or step.d or abs(step.a + step.e) > 1e-9 or file.crs.to_epsg() != 4326:
                raise ValueError('the file is not laid out as expected')
            window = from_bounds(region.west, region.south, region.east, region.north, step).round_offsets().round_lengths()
            raw = file.read(1, window=window)
            west, north = step.c + window.col_off * step.a, step.f + window.row_off * step.e
            missing = file.nodata
            size = step.a
    except RasterioIOError as error:
        if '404' in str(error) or 'No such file' in str(error) or 'does not exist' in str(error):
            raise NotPublished(where) from error
        if online:
            raise Refused(where) from error
        raise
    values = raw.astype('float64')
    # The provider does not say how cells without data are marked. Rain cannot be negative.
    values[~np.isfinite(values) | (values < 0) | (values == missing)] = np.nan
    return Rain(Grid(west, north, size, *values.shape), values, sha256(raw.tobytes()).hexdigest())
