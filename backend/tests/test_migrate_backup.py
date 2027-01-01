"""A copy of the database before any migration writes to it.

``migrate_on_startup`` runs ``alembic upgrade head`` against the live file
on every boot. A migration that drops or rebuilds a table against the live
file is unrecoverable without a copy of the previous state -- SYS-034 --
and the copy was human-run only (the hand-made files in ``backend/backups/``).

These tests pin the behaviour that makes the automatic copy worth anything:

* a database that is **not** at head gets a backup, and the backup is a
  *usable* database -- a copy that cannot be opened protects nothing;
* a database that **is** at head gets no backup (nothing is about to
  change, so a copy would be noise);
* a database with **no file** behind it (in-memory, PostgreSQL) does not
  fail the migration path -- there is nothing to copy;
* the backups directory is **bounded**, so it cannot grow without limit;
* a backup that **cannot** taken stops the migration, rather than letting a
  destructive one run unbacked.

These run against REAL temporary SQLite databases and a temporary backups
directory, never against the developer's own data. The copy lands in the
backups folder that belongs with the database it protects: the
installation's own ``<external>/backups`` for the live database
(``paths.get_backups_dir()``), a ``backups`` folder beside the file for
anything else -- which is why a temporary database's copy stays in the
temporary tree instead of landing in the developer's real backups folder.
"""

import os
import sqlite3
from datetime import datetime, timedelta
from pathlib import Path

import pytest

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


def _run(monkeypatch, tmp_path, db: Path) -> None:
    """Run the migration path against a temporary database, with the
    backups directory redirected into the same temporary tree."""
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db.as_posix()}")
    monkeypatch.setenv("SALON_DATA_DIR", str(tmp_path))
    import app.db.migrate_on_startup as startup

    startup.migrate_on_startup()


def _version(db: Path) -> str | None:
    """The revision stamped on a database, or None when it carries none."""
    conn = sqlite3.connect(db)
    try:
        row = conn.execute("SELECT version_num FROM alembic_version").fetchone()
    except sqlite3.OperationalError:
        return None
    finally:
        conn.close()
    return row[0] if row else None


def _backups(tmp_path) -> list[Path]:
    return sorted((tmp_path / "backups").glob("*.db"))


def test_migration_writes_a_usable_backup_before_it_upgrades(monkeypatch, tmp_path):
    """The copy is taken, it opens, and it holds the pre-migration row."""
    db = _make_db(
        tmp_path,
        sql="CREATE TABLE customers (customer_id INTEGER PRIMARY KEY);"
        "INSERT INTO customers (customer_id) VALUES (7);",
        version=None,
    )
    _run(monkeypatch, tmp_path, db)

    backups = _backups(tmp_path)
    assert len(backups) == 1, "the migration wrote no backup"
    copy = backups[0]

    conn = sqlite3.connect(copy)
    try:
        # A copy that cannot be opened is not a backup.
        assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        # The row that was in the database BEFORE the migration is in it.
        assert conn.execute("SELECT customer_id FROM customers").fetchall() == [(7,)]
    finally:
        conn.close()

    # The copy predates the migration: it carries no revision, while the
    # live database was carried to head.
    assert _version(copy) is None
    assert _version(db) == _head()


def test_database_already_at_head_writes_no_backup(monkeypatch, tmp_path):
    """Nothing is about to change, so a copy would be noise."""
    db = _make_db(
        tmp_path,
        sql="CREATE TABLE customers (customer_id INTEGER PRIMARY KEY);",
        version=_head(),
    )
    _run(monkeypatch, tmp_path, db)

    assert _backups(tmp_path) == []
    assert _version(db) == _head()


def test_a_database_with_no_file_behind_it_is_not_backed_up(monkeypatch, tmp_path):
    """In-memory SQLite and PostgreSQL have no file to copy."""
    monkeypatch.setenv("SALON_DATA_DIR", str(tmp_path))
    import app.db.migrate_on_startup as startup

    assert startup._backup_before_migration("sqlite://", populated=True) is None
    assert startup._backup_before_migration("sqlite:///:memory:", populated=True) is None
    assert (
        startup._backup_before_migration(
            "sqlite:///file:memdb1?mode=memory&uri=true", populated=True
        )
        is None
    )
    assert (
        startup._backup_before_migration(
            "postgresql://salon@localhost:5432/salon", populated=True
        )
        is None
    )
    assert list((tmp_path / "backups").glob("*")) == []


def test_an_in_memory_database_does_not_crash_the_migration_path(monkeypatch, tmp_path):
    """The migration path's own failure on an in-memory database is not the
    backup step's failure."""
    monkeypatch.setenv("DATABASE_URL", "sqlite://")
    monkeypatch.setenv("SALON_DATA_DIR", str(tmp_path))
    import app.db.migrate_on_startup as startup

    with pytest.raises(RuntimeError) as excinfo:
        startup.migrate_on_startup()

    # An in-memory database cannot keep a stamp between connections -- the
    # pre-existing reason the migration reports a half-provisioned schema.
    # The backup step must not be the reason it fails.
    assert "half-provisioned" in str(excinfo.value)
    assert list((tmp_path / "backups").glob("*")) == []


def test_the_copy_lands_in_the_folder_that_belongs_with_the_database(monkeypatch, tmp_path):
    """The installation's database keeps its copy in the installation's own
    backups folder; a database from anywhere else keeps it beside itself."""
    external = tmp_path / "external"
    monkeypatch.setenv("SALON_DATA_DIR", str(external))
    import app.db.migrate_on_startup as startup

    # The installation's own database -> the installation's own backups.
    assert (
        startup._backups_dir(external / "data" / "salon_pro.db")
        == external / "backups"
    )
    # A database from anywhere else keeps its copy beside itself, so a
    # test's temporary database never writes into the real installation's
    # backups folder.
    assert (
        startup._backups_dir(tmp_path / "scratch" / "other.db")
        == tmp_path / "scratch" / "backups"
    )


def test_old_backups_are_pruned_to_the_retention_limit(monkeypatch, tmp_path):
    """The backups directory is bounded: it cannot grow without limit."""
    import app.db.migrate_on_startup as startup

    backups_dir = tmp_path / "backups"
    backups_dir.mkdir()
    # A history of older copies, as a real backups directory accumulates.
    # The names carry a real timestamp, so they order the way the copies
    # were made.
    base = datetime(2020, 1, 1)
    old_names: list[str] = []
    for i in range(startup._BACKUP_RETENTION + 2):
        moment = base + timedelta(days=i)
        old = backups_dir / (
            f"startup{startup._BACKUP_INFIX}{moment.strftime('%Y%m%d-%H%M%S')}.db"
        )
        sqlite3.connect(str(old)).close()
        os.utime(old, (moment.timestamp(), moment.timestamp()))
        old_names.append(old.name)

    db = _make_db(
        tmp_path,
        sql="CREATE TABLE customers (customer_id INTEGER PRIMARY KEY);",
        version=None,
    )
    _run(monkeypatch, tmp_path, db)

    kept = sorted(p.name for p in backups_dir.glob(f"startup{startup._BACKUP_INFIX}*.db"))
    assert len(kept) == startup._BACKUP_RETENTION
    # The two oldest copies are gone; the newest ones -- including the copy
    # this migration just made -- are kept.
    assert old_names[0] not in kept
    assert old_names[1] not in kept
    assert old_names[-1] in kept
    assert len([name for name in kept if name in old_names]) == startup._BACKUP_RETENTION - 1
    assert any(name not in old_names for name in kept)


def test_a_failed_backup_stops_the_migration(monkeypatch, tmp_path):
    """No copy, no destructive migration: the boot fails loudly instead."""
    db = _make_db(
        tmp_path,
        sql="CREATE TABLE customers (customer_id INTEGER PRIMARY KEY);",
        version=None,
    )
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db.as_posix()}")
    monkeypatch.setenv("SALON_DATA_DIR", str(tmp_path))
    import app.db.migrate_on_startup as startup

    def _no_space(source, dest):
        raise OSError("no space left on device")

    monkeypatch.setattr(startup, "_copy_sqlite", _no_space)
    with pytest.raises(RuntimeError, match="without a backup"):
        startup.migrate_on_startup()

    # The migration did not run: the database is still unstamped.
    assert _version(db) is None
    assert _backups(tmp_path) == []


def test_an_operator_can_migrate_without_a_backup_when_told_to(monkeypatch, tmp_path):
    """The documented escape hatch: the operator has made their own copy."""
    db = _make_db(
        tmp_path,
        sql="CREATE TABLE customers (customer_id INTEGER PRIMARY KEY);",
        version=None,
    )
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db.as_posix()}")
    monkeypatch.setenv("SALON_DATA_DIR", str(tmp_path))
    import app.db.migrate_on_startup as startup

    def _no_space(source, dest):
        raise OSError("no space left on device")

    monkeypatch.setattr(startup, "_copy_sqlite", _no_space)
    monkeypatch.setenv(startup._SKIP_BACKUP_ENV, "1")
    startup.migrate_on_startup()

    assert _version(db) == _head()
    assert _backups(tmp_path) == []
