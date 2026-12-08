"""Startup provisioning: Alembic is the single schema source.

Replaces the deleted ``ensure_runtime_schema`` (boot-time create_all +
SQLite repair). ``migrate_on_startup`` now provisions every boot path:

* at head           -> no-op
* stamped behind    -> upgrade head
* unstamped+empty   -> upgrade head from base
* unstamped+populated (legacy packaged shape) -> stamp at the revision
  before the cutover repair, then upgrade (the repair revision is
  inspect-first/idempotent; blind upgrade from base against live legacy
  data is deliberately never attempted).

These run migrate_on_startup against REAL temporary SQLite databases
(the probe and Alembic must agree on one file), not fakes.
"""

import sqlite3
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]


def _head() -> str:
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    cfg = Config(str(BACKEND_ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    return ScriptDirectory.from_config(cfg).get_current_head()


def _make_db(tmp_path, *, sql: str = "", version: str | None = None):
    db = tmp_path / "startup.db"
    conn = sqlite3.connect(db)
    conn.execute(
        "CREATE TABLE IF NOT EXISTS alembic_version (version_num VARCHAR(32) NOT NULL)"
    )
    if sql:
        conn.executescript(sql)
    if version is not None:
        conn.execute("INSERT INTO alembic_version VALUES (?)", (version,))
    conn.commit()
    conn.close()
    return db


def _run(monkeypatch, db: Path):
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db.as_posix()}")
    import app.db.migrate_on_startup as startup

    startup.migrate_on_startup()


def _stamped(db: Path) -> str:
    conn = sqlite3.connect(db)
    row = conn.execute("SELECT version_num FROM alembic_version").fetchone()
    conn.close()
    assert row is not None, "alembic_version has no row"
    return row[0]


def _has_table(db: Path, name: str) -> bool:
    conn = sqlite3.connect(db)
    row = conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name=?", (name,)
    ).fetchone()
    conn.close()
    return row is not None


def test_migrate_on_startup_noop_when_at_head(monkeypatch, tmp_path):
    head = _head()
    db = _make_db(
        tmp_path,
        sql="CREATE TABLE customers (customer_id INTEGER PRIMARY KEY);",
        version=head,
    )
    _run(monkeypatch, db)
    assert _stamped(db) == head


def test_migrate_on_startup_stamps_then_upgrades_legacy(monkeypatch, tmp_path):
    db = _make_db(
        tmp_path,
        sql="CREATE TABLE customers (customer_id INTEGER PRIMARY KEY);",
        version=None,
    )
    _run(monkeypatch, db)
    assert _stamped(db) == "rtcut20261"
    # The pre-existing table survived the stamp+upgrade route.
    assert _has_table(db, "customers")


def test_migrate_on_startup_upgrades_empty_without_stamp(monkeypatch, tmp_path):
    db = _make_db(tmp_path, sql="", version=None)
    conn = sqlite3.connect(db)
    conn.execute("DROP TABLE alembic_version")
    conn.commit()
    conn.close()
    _run(monkeypatch, db)
    assert _stamped(db) == "rtcut20261"
    # A from-base upgrade built the real schema.
    assert _has_table(db, "customers")
