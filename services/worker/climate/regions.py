"""The parts of the world that rain is read for. To cover another country, add a line here and its test.

Both sources reach further: CHIRPS covers land from 60° S to 60° N, NASA POWER the whole globe. A window is always read whole,
so that requests tell nothing about where sites are. The time and space it takes grow with its size.
"""
from dataclasses import dataclass

from shapely.geometry.base import BaseGeometry


@dataclass(frozen=True)
class Region:
    code: str
    west: float
    south: float
    east: float
    north: float

    def covers(self, place: BaseGeometry) -> bool:
        west, south, east, north = place.bounds
        return self.west < west and self.south < south and east < self.east and north < self.north


# From the smallest to the largest.
REGIONS = [
    Region('iraq', 38.0, 28.5, 49.5, 38.0),
    Region('mena', -18.0, -2.0, 64.0, 43.0),  # from Mauritania to Iran, and from Somalia to Türkiye
]


def region_for(places: list[BaseGeometry], most: str = 'mena') -> Region:
    """The smallest region that holds all places, but none larger than "most". What lies outside that one is left out."""
    allowed = REGIONS[: [region.code for region in REGIONS].index(most) + 1]
    return next((region for region in allowed if all(region.covers(place) for place in places)), allowed[-1])
