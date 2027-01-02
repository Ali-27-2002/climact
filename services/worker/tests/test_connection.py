"""The address of the database, as people paste it. Every password here is made up."""
import psycopg
import pytest

from climate import __main__ as program
from climate import store

ADDRESS = 'postgresql://raqim_worker.project:{}@pooler.example.org:5432/postgres'


@pytest.mark.parametrize('password', ['plain123', 'a@b', 'a@b@c', 'x#y/z?w', 'one:two', '50%off', 'a b', '[ab]', "q'uote!$&"])
def test_any_password_arrives_as_it_was_typed(password):
    found = psycopg.conninfo.conninfo_to_dict(store.with_safe_password(ADDRESS.format(password) + '\n'))
    assert found == dict(user='raqim_worker.project', password=password, host='pooler.example.org', port='5432', dbname='postgres')


def test_a_password_that_is_encoded_already_stays():
    assert psycopg.conninfo.conninfo_to_dict(store.with_safe_password(ADDRESS.format('a%40b')))['password'] == 'a@b'


def test_an_address_without_a_password_stays():
    assert store.with_safe_password('postgresql://postgres@127.0.0.1:5433/postgres') == 'postgresql://postgres@127.0.0.1:5433/postgres'


@pytest.mark.parametrize('message, reason', [
    ('FATAL:  password authentication failed for user "x"', 'password'),
    ('failed to resolve host \'tail-of-secret@pooler\'', 'not found'),
    ('something about tail-of-secret', 'did not accept')])
def test_the_public_log_never_repeats_the_address(monkeypatch, capsys, message, reason):
    def refuse(*_, **__):
        raise psycopg.OperationalError(message)
    monkeypatch.setattr(store.psycopg, 'connect', refuse)
    monkeypatch.setenv('CLIMATE_DATABASE_URL', ADDRESS.format('tail-of-secret'))
    assert program.main() == 1
    said = capsys.readouterr()
    assert reason in said.out
    assert 'secret' not in said.out + said.err
