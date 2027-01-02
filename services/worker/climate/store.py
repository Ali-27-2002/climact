"""Everything the worker reads and writes. It signs in as raqim_worker, which can reach nothing else."""
import json
import re
from dataclasses import dataclass
from datetime import date
from urllib.parse import quote

import psycopg
from shapely.geometry import shape
from shapely.geometry.base import BaseGeometry

from .months import last_day


@dataclass(frozen=True)
class Result:
    area: str
    indicator: str
    month: date
    value: float | None
    missing: str | None
    coverage: float | None
    finality: str
    method: str


class NoConnection(Exception):
    """Says why in words of our own: the log is public, and a driver may repeat parts of the address."""


def with_safe_password(address: str) -> str:
    """Encodes the signs of a password that mean something else in an address, such as @ and #."""
    parts = re.fullmatch(r'(postgres(?:ql)?://[^:/@]+:)(.*)(@[^@]+)', address.strip(), re.DOTALL)
    if not parts:
        return address.strip()
    before, password, after = parts.groups()
    already = re.fullmatch(r'(?:[A-Za-z0-9\-._~!$&\'()*+,;=]|%[0-9A-Fa-f]{2})*', password)
    return before + (password if already else quote(password, safe='')) + after


def connect(address: str) -> psycopg.Connection:
    try:
        # The pooler of Supabase does not keep prepared statements.
        return psycopg.connect(with_safe_password(address), autocommit=True, prepare_threshold=None, application_name='raqim-climate')
    except psycopg.Error as error:
        why = str(error)
        if 'password authentication failed' in why:
            reason = 'the password in CLIMATE_DATABASE_URL is not the one of the database'
        elif 'resolve' in why or 'Name or service' in why:
            reason = 'the server in CLIMATE_DATABASE_URL was not found'
        else:
            reason = f'the database did not accept the connection, {type(error).__name__}'
    raise NoConnection(reason)


class Store:
    def __init__(self, address: str, software: str):
        self.db = connect(address)
        self.software = software

    def targets(self) -> dict[str, BaseGeometry]:
        rows = self.db.execute('select area_id::text, shape from private.climate_targets()').fetchall()
        return {area: shape(json.loads(text)) for area, text in rows}

    def current(self, areas: list[str], indicator: str) -> dict[str, dict[date, tuple[float | None, str, str]]]:
        """area -> month -> (value, finality, id of the run that brought it)"""
        found: dict[str, dict] = {area: {} for area in areas}
        rows = self.db.execute(
            '''select area_id::text, period_start, value, finality, ingestion_run_id::text from climate.observations
               where superseded_at is null and indicator_id = %s and area_id = any(%s::uuid[])''', (indicator, areas))
        for area, month, value, finality, run in rows:
            found[area][month] = value, finality, run
        return found

    def _dataset(self, source: str) -> str:
        return self.db.execute('select id::text from climate.datasets where source_id = %s and retired_on is null', (source,)).fetchone()[0]

    def run(self, source: str, address: str, payload: str, version: str | None) -> str:
        return self.db.execute(
            '''insert into climate.ingestion_runs (dataset_id, status, source_uri, payload_sha256, provider_version, software_version, finished_at)
               values (%s, 'succeeded', %s, %s, %s, %s, now()) returning id::text''',
            (self._dataset(source), address, payload, version, self.software)).fetchone()[0]

    def failed(self, source: str, address: str, error: Exception) -> None:
        self.db.execute(
            '''insert into climate.ingestion_runs (dataset_id, status, source_uri, software_version, finished_at, error)
               values (%s, 'failed', %s, %s, now(), %s)''',
            (self._dataset(source), address, self.software, type(error).__name__))

    def save(self, source: str, run: str, results: list[Result]) -> int:
        """Stores what is new or has changed. A changed value is added and the earlier one marked, never overwritten."""
        dataset = self._dataset(source)
        added = 0
        with self.db.transaction():
            for one in results:
                value = None if one.value is None else round(one.value, 3)
                earlier = self.db.execute(
                    '''select o.id, o.value, o.missing_reason, o.finality from climate.observations o join climate.methodologies m on m.id = o.methodology_id
                       where o.superseded_at is null and o.area_id = %s and o.indicator_id = %s and o.dataset_id = %s and m.code = %s and o.period_start = %s''',
                    (one.area, one.indicator, dataset, one.method, one.month)).fetchone()
                if earlier:
                    if earlier[1:] == (value, one.missing, one.finality):
                        continue
                    self.db.execute('update climate.observations set superseded_at = now() where id = %s', (earlier[0],))
                self.db.execute(
                    '''insert into climate.observations (indicator_id, dataset_id, area_id, period_start, period_end, methodology_id, ingestion_run_id,
                                                         value, missing_reason, coverage, finality)
                       select %s, %s, %s, %s, %s, id, %s, %s, %s, %s, %s from climate.methodologies where code = %s order by version desc limit 1''',
                    (one.indicator, dataset, one.area, one.month, last_day(one.month), run, value, one.missing, one.coverage, one.finality, one.method))
                added += 1
        return added
