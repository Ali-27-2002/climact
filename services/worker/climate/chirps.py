"""CHIRPS v3.0 monthly rainfall, final version. https://www.chc.ucsb.edu/data/chirps3"""
from dataclasses import dataclass
from datetime import date
from hashlib import sha256

import numpy as np
import rasterio
from rasterio.errors import RasterioIOError
from rasterio.windows import from_bounds
from shapely.geometry.base import BaseGeometry

from .grid import Grid

ADDRESS = 'https://data.chc.ucsb.edu/products/CHIRPS/v3.0/monthly/global/tifs/chirps-v3.0.{:%Y.%m}.tif'
# Iraq with a margin. Always the same window, so that requests tell nothing about where sites are.
WEST, SOUTH, EAST, NORTH = 38.0, 28.5, 49.5, 38.0


@dataclass(frozen=True)
class Rain:
    grid: Grid
    values: np.ndarray  # mm, NaN where there is no data
    sha256: str


class NotPublished(Exception):
    pass


def covers(place: BaseGeometry) -> bool:
    west, south, east, north = place.bounds
    return WEST < west and SOUTH < south and east < EAST and north < NORTH


def fetch(month: date, address: str = ADDRESS) -> Rain:
    where = address.format(month)
    source = f'/vsicurl/{where}' if where.startswith('https:') else where
    options = dict(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif',
                   GDAL_HTTP_MAX_RETRY='4', GDAL_HTTP_RETRY_DELAY='5', GDAL_HTTP_TIMEOUT='120')
    try:
        with rasterio.Env(**options), rasterio.open(source) as file:
            step = file.transform
            if file.count != 1 or step.b or step.d or abs(step.a + step.e) > 1e-9 or file.crs.to_epsg() != 4326:
                raise ValueError('the file is not laid out as expected')
            window = from_bounds(WEST, SOUTH, EAST, NORTH, step).round_offsets().round_lengths()
            raw = file.read(1, window=window)
            west, north = step.c + window.col_off * step.a, step.f + window.row_off * step.e
            missing = file.nodata
            size = step.a
    except RasterioIOError as error:
        if '404' in str(error) or 'No such file' in str(error) or 'does not exist' in str(error):
            raise NotPublished(where) from error
        raise
    values = raw.astype('float64')
    # The provider does not say how cells without data are marked. Rain cannot be negative.
    values[~np.isfinite(values) | (values < 0) | (values == missing)] = np.nan
    return Rain(Grid(west, north, size, *values.shape), values, sha256(raw.tobytes()).hexdigest())
