"""POS-17: SQLite durability is a deployment choice, not a hardcoded pragma."""

from app.core.config import settings
from app.db.session import sqlite_synchronous_mode


def test_default_is_normal(monkeypatch):
    monkeypatch.setattr(settings, "SQLITE_SYNCHRONOUS", "NORMAL")
    assert sqlite_synchronous_mode() == "NORMAL"


def test_full_is_honoured_for_unreliable_power(monkeypatch):
    monkeypatch.setattr(settings, "SQLITE_SYNCHRONOUS", "full")
    assert sqlite_synchronous_mode() == "FULL"


def test_unknown_value_falls_back_to_normal(monkeypatch):
    # Never interpolate arbitrary text into a PRAGMA.
    monkeypatch.setattr(settings, "SQLITE_SYNCHRONOUS", "NORMAL; DROP TABLE users")
    assert sqlite_synchronous_mode() == "NORMAL"


def test_empty_value_falls_back_to_normal(monkeypatch):
    monkeypatch.setattr(settings, "SQLITE_SYNCHRONOUS", "")
    assert sqlite_synchronous_mode() == "NORMAL"
