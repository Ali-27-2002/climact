"""A month is its first day."""
from calendar import monthrange
from datetime import date, timedelta

FIRST = date(1991, 1, 1)  # the normal period begins here
NORMAL = range(1991, 2021)


def last_day(month: date) -> date:
    return month.replace(day=monthrange(month.year, month.month)[1])


def following(month: date) -> date:
    return last_day(month) + timedelta(days=1)


def completed(today: date, first: date = FIRST) -> list[date]:
    """Every month from the first one that is over today."""
    found = []
    while last_day(first) < today:
        found.append(first)
        first = following(first)
    return found
