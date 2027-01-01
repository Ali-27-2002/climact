"""Rain compared with the mean of the same month in 1991-2020."""
from datetime import date

from .months import NORMAL

TOO_LOW = 5.0  # mm; below this a percentage is meaningless

Value = tuple[float | None, str | None]  # a number, or the reason why there is none


def normal(rain: dict[date, float | None], calendar_month: int) -> Value | None:
    """None while one of the thirty years has not been fetched: that is not a gap in the data."""
    years = [date(year, calendar_month, 1) for year in NORMAL]
    if any(year not in rain for year in years):
        return None
    values = [rain[year] for year in years]
    if None in values:
        return None, 'insufficient_coverage'
    return sum(values) / len(values), None


def percent(total: float | None, mean: Value) -> Value:
    if total is None or mean[0] is None:
        return None, 'insufficient_coverage'
    if mean[0] < TOO_LOW:
        return None, 'normal_too_low'
    return total / mean[0] * 100, None
