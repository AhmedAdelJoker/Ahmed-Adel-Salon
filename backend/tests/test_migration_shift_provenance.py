import sqlite3
from contextlib import contextmanager
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory

BACKEND_ROOT = Path(__file__).resolve().parent.parent
PREVIOUS = "s7d8e9f0a2b1"
REVISION = "t8e9f0a1b2c3"


@contextmanager
def _pointed_at(database_url: str):
    import os

    from app.core import config as config_module

    previous_env = os.environ.get("DATABASE_URL")
    previous_settings = config_module.settings.DATABASE_URL
    os.environ["DATABASE_URL"] = database_url
    config_module.settings.DATABASE_URL = database_url
    try:
        yield
    finally:
        config_module.settings.DATABASE_URL = previous_settings
        if previous_env is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = previous_env


def _config(database_url: str) -> Config:
    config = Config(str(BACKEND_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    config.set_main_option("sqlalchemy.url", database_url)
    return config


def _alembic(database_url: str, action: str, revision: str) -> None:
    with _pointed_at(database_url):
        config = _config(database_url)
        if action == "upgrade":
            command.upgrade(config, revision)
        else:
            command.downgrade(config, revision)


def _stamp(database_url: str, revision: str) -> None:
    with _pointed_at(database_url):
        command.stamp(_config(database_url), revision)


def _legacy_database(path: Path, *, existing_cash_shift: bool = False) -> str:
    conn = sqlite3.connect(path)
    conn.execute("PRAGMA foreign_keys=ON")
    conn.executescript(
        """
        CREATE TABLE users (id INTEGER PRIMARY KEY, username VARCHAR(100));
        CREATE TABLE pos_shifts (
            id INTEGER PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES users(id),
            status VARCHAR(20) NOT NULL,
            opened_at DATETIME NOT NULL,
            closed_at DATETIME
        );
        CREATE TABLE invoices (
            id INTEGER PRIMARY KEY,
            shift_id INTEGER REFERENCES pos_shifts(id)
        );
        CREATE TABLE expenses (
            id INTEGER PRIMARY KEY,
            shift_id INTEGER REFERENCES pos_shifts(id)
        );
        CREATE TABLE cash_transactions (
            id INTEGER PRIMARY KEY,
            reference_type VARCHAR(50),
            reference_id INTEGER,
            is_voided BOOLEAN NOT NULL DEFAULT FALSE
            , shift_id INTEGER REFERENCES pos_shifts(id)
        );
        """
    )
    conn.execute("INSERT INTO users VALUES (1, 'cashier')")
    conn.executemany(
        "INSERT INTO pos_shifts (id, user_id, status, opened_at, closed_at) VALUES (?, 1, ?, ?, ?)",
        [
            (1, "closed", "2026-01-01 09:00:00", "2026-01-01 20:00:00"),
            (2, "open", "2026-01-02 09:00:00", None),
        ],
    )
    conn.execute("INSERT INTO invoices VALUES (10, 1)")
    conn.execute("INSERT INTO expenses VALUES (20, 2)")
    conn.executemany(
        "INSERT INTO cash_transactions (id, reference_type, reference_id, is_voided) VALUES (?, ?, ?, ?)",
        [
            (1, "pos_shift", 1, 0),
            (2, "invoice", 10, 0),
            (3, "expense", 20, 0),
            (4, "pos_shift", 2, 1),
            (5, "pos_shift", 999, 0),
            (6, None, None, 0),
        ],
    )
    if existing_cash_shift:
        conn.execute("UPDATE cash_transactions SET shift_id = 2 WHERE id = 6")
    conn.commit()
    conn.close()
    return f"sqlite:///{path.as_posix()}"


def _columns(conn: sqlite3.Connection, table: str) -> set[str]:
    return {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}


def test_shift_provenance_migration_is_single_headed():
    config = _config("sqlite:///:memory:")
    script = ScriptDirectory.from_config(config)
    # The invariant is "exactly one head" (no branched chain), not "this
    # revision is still the head forever" — later migrations legitimately
    # extend the chain past REVISION.
    heads = script.get_heads()
    assert len(heads) == 1, f"expected a single alembic head, got {heads}"
    assert script.get_revision(REVISION).down_revision == PREVIOUS


def test_migration_adds_fields_and_only_deterministic_cash_links(tmp_path):
    path = tmp_path / "legacy.db"
    url = _legacy_database(path)
    _stamp(url, PREVIOUS)
    _alembic(url, "upgrade", REVISION)

    conn = sqlite3.connect(path)
    try:
        expected = {
            "close_reason",
            "denominations_json",
            "discrepancy_note",
            "opened_by_user_id",
            "closed_by_user_id",
            "manager_reviewed_by_user_id",
            "manager_review_note",
        }
        assert expected <= _columns(conn, "pos_shifts")
        assert "shift_id" in _columns(conn, "cash_transactions")
        assert conn.execute(
            "SELECT opened_by_user_id, closed_by_user_id, close_reason "
            "FROM pos_shifts WHERE id = 1"
        ).fetchone() == (1, None, None)
        assert dict(conn.execute("SELECT id, shift_id FROM cash_transactions")) == {
            1: 1,
            2: 1,
            3: 2,
            4: None,
            5: None,
            6: None,
        }
        indexes = {
            row[1] for row in conn.execute("PRAGMA index_list(cash_transactions)")
        }
        assert "ix_cash_transactions_shift_id" in indexes
        assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
        assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    finally:
        conn.close()

    _alembic(url, "downgrade", PREVIOUS)
    conn = sqlite3.connect(path)
    try:
        assert "shift_id" not in _columns(conn, "cash_transactions")
        assert "opened_by_user_id" not in _columns(conn, "pos_shifts")
        assert conn.execute("SELECT COUNT(*) FROM cash_transactions").fetchone()[0] == 6
        assert conn.execute("SELECT COUNT(*) FROM pos_shifts").fetchone()[0] == 2
    finally:
        conn.close()

    _alembic(url, "upgrade", REVISION)
    conn = sqlite3.connect(path)
    try:
        assert dict(conn.execute("SELECT id, shift_id FROM cash_transactions")) == {
            1: 1,
            2: 1,
            3: 2,
            4: None,
            5: None,
            6: None,
        }
    finally:
        conn.close()


def test_migration_preserves_an_existing_cash_shift_link(tmp_path):
    path = tmp_path / "partially-upgraded.db"
    url = _legacy_database(path, existing_cash_shift=True)
    _stamp(url, PREVIOUS)
    _alembic(url, "upgrade", REVISION)

    conn = sqlite3.connect(path)
    try:
        assert conn.execute(
            "SELECT shift_id FROM cash_transactions WHERE id = 6"
        ).fetchone() == (2,)
        assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
    finally:
        conn.close()
