"""Which grid cells a place touches, and how much of it lies in each."""
from dataclasses import dataclass
from math import cos, floor, radians

import numpy as np
import shapely
from shapely.geometry.base import BaseGeometry

MIN_COVERAGE = 0.8


@dataclass(frozen=True)
class Grid:
    """North-up cells. west and north are the outer edges of the first cell."""

    west: float
    north: float
    size: float
    rows: int
    columns: int

    def cells(self, place: BaseGeometry) -> list[tuple[int, int, float]]:
        """(row, column, weight), weights adding up to 1. The whole place must lie inside the grid."""
        west, south, east, north = place.bounds
        first_row, last_row = floor((self.north - north) / self.size), floor((self.north - south) / self.size)
        first_column, last_column = floor((west - self.west) / self.size), floor((east - self.west) / self.size)
        if first_row < 0 or first_column < 0 or last_row >= self.rows or last_column >= self.columns:
            raise ValueError('the place lies outside the grid')
        if place.area == 0:
            return [(first_row, first_column, 1.0)]
        found = []
        for row in range(first_row, last_row + 1):
            top = self.north - row * self.size
            # A degree of longitude is shorter further north.
            width = cos(radians(top - self.size / 2))
            for column in range(first_column, last_column + 1):
                left = self.west + column * self.size
                part = shapely.box(left, top - self.size, left + self.size, top).intersection(place).area * width
                if part > 0:
                    found.append((row, column, part))
        total = sum(part for _, _, part in found)
        return [(row, column, part / total) for row, column, part in found]


def area_mean(values: np.ndarray, cells: list[tuple[int, int, float]]) -> tuple[float | None, float]:
    """The mean over the cells that have data (not NaN), and the share of the place they cover."""
    pairs = [(float(values[row, column]), weight) for row, column, weight in cells]
    covered = sum(weight for value, weight in pairs if not np.isnan(value))
    if covered < MIN_COVERAGE - 1e-9:
        return None, covered
    return sum(value * weight for value, weight in pairs if not np.isnan(value)) / covered, min(covered, 1.0)
