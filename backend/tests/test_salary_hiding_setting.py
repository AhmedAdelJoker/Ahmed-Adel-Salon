"""F-10: the BusinessSettings `hide_salaries_in_hr` privacy toggle.

The backend only stores and exposes the boolean — the frontend decides which
viewers see masked salary columns (owner/admin bypass). These tests cover the
storage surface: the default on a fresh row, the owner/admin write with the
shared optimistic-lock bump, the manager/cashier 403s, and a static sanity
check of the migration module (no DB run: the migration chain itself is
exercised end-to-end by test_migrate_on_startup against temporary SQLite
files).
"""
import importlib.util
from pathlib import Path

from app.models.business_settings import BusinessSettings
from tests.helpers import auth_headers, make_user

BACKEND_ROOT = Path(__file__).resolve().parents[1]
MIGRATION_PATH = (
    BACKEND_ROOT / "alembic" / "versions" / "hidesal20261_hide_salaries_in_hr.py"
)


def _owner(client, db_session, username="owner_sal", password="Owner123"):
    make_user(db_session, username=username, password=password, role="owner")
    return auth_headers(client, username, password)


def test_get_settings_exposes_hide_salaries_in_hr_default_false(client, db_session):
    """Fresh install: the lazily-created settings row reports False, under the
    camelCase alias every other field in this payload uses (taxRate, etc.)."""
    headers = _owner(client, db_session)
    resp = client.get("/api/v1/business-settings", headers=headers)
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["hideSalariesInHr"] is False


def test_owner_patch_shop_sets_and_persists_flag(client, db_session):
    headers = _owner(client, db_session)
    before = client.get("/api/v1/business-settings", headers=headers).json()

    resp = client.patch(
        "/api/v1/business-settings/shop",
        json={"hideSalariesInHr": True},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["hideSalariesInHr"] is True
    # The shared optimistic-lock counter bumps like every other settings write.
    assert body["version"] == before["version"] + 1

    # Persisted on the row itself.
    row = (
        db_session.query(BusinessSettings).filter(BusinessSettings.id == 1).first()
    )
    assert row is not None
    assert row.hide_salaries_in_hr is True

    # And a fresh GET still reports True.
    got = client.get("/api/v1/business-settings", headers=headers)
    assert got.status_code == 200, got.text
    assert got.json()["hideSalariesInHr"] is True


def test_patch_shop_accepts_snake_case_key(client, db_session):
    """populate_by_name: both hideSalariesInHr and hide_salaries_in_hr parse."""
    headers = _owner(client, db_session)
    resp = client.patch(
        "/api/v1/business-settings/shop",
        json={"hide_salaries_in_hr": True},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["hideSalariesInHr"] is True


def test_admin_can_toggle_salary_hiding(client, db_session):
    make_user(db_session, username="admin_sal", password="Admin123", role="admin")
    headers = auth_headers(client, "admin_sal", "Admin123")
    resp = client.patch(
        "/api/v1/business-settings/shop",
        json={"hideSalariesInHr": True},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["hideSalariesInHr"] is True


def test_manager_cannot_toggle_salary_hiding(client, db_session):
    """Managers write working hours only through the settings domains."""
    make_user(db_session, username="mgr_sal", password="Manager123", role="manager")
    headers = auth_headers(client, "mgr_sal", "Manager123")
    resp = client.patch(
        "/api/v1/business-settings/shop",
        json={"hideSalariesInHr": True},
        headers=headers,
    )
    assert resp.status_code == 403, resp.text


def test_cashier_cannot_toggle_salary_hiding(client, db_session):
    make_user(db_session, username="cash_sal", password="Cashier123", role="cashier")
    headers = auth_headers(client, "cash_sal", "Cashier123")
    resp = client.patch(
        "/api/v1/business-settings/shop",
        json={"hideSalariesInHr": True},
        headers=headers,
    )
    assert resp.status_code == 403, resp.text


def test_migration_module_is_reversible_and_targets_the_right_column():
    """Static check of hidesal20261: right revision ids, adds
    business_settings.hide_salaries_in_hr NOT NULL server_default '0', drops
    it on downgrade, is idempotent on create_all-built databases, and
    survives the legacy stamp+upgrade route against a bare database."""
    assert MIGRATION_PATH.exists(), MIGRATION_PATH
    spec = importlib.util.spec_from_file_location("hidesal20261_migration", MIGRATION_PATH)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    assert mod.revision == "hidesal20261"
    assert mod.down_revision == "droptimeoff20261"

    calls: list = []

    class _FakeOp:
        def get_bind(self):
            return "bind"

        def add_column(self, table, column):
            calls.append(
                (
                    "add",
                    table,
                    column.name,
                    column.nullable,
                    column.server_default.arg if column.server_default else None,
                )
            )

        def batch_alter_table(self, table):
            class _Batch:
                def __enter__(self):
                    return self

                def __exit__(self, *exc):
                    return False

                def drop_column(self, name):
                    calls.append(("drop", table, name))

            return _Batch()

    class _FakeInspector:
        def __init__(self, *, tables, columns):
            self._tables = tables
            self._columns = columns

        def get_table_names(self):
            return list(self._tables)

        def get_columns(self, table):
            assert table == "business_settings"
            return [{"name": name} for name in self._columns]

    mod.op = _FakeOp()

    # Table absent (legacy bare database) -> both directions no-op.
    bare = lambda bind: _FakeInspector(tables={"customers"}, columns=())
    mod.inspect = bare
    mod.upgrade()
    mod.downgrade()
    assert calls == []

    # Table present, column absent -> upgrade adds it, NOT NULL with
    # server_default '0'.
    mod.inspect = lambda bind: _FakeInspector(
        tables={"business_settings"}, columns={"id"}
    )
    mod.upgrade()
    assert calls == [("add", "business_settings", "hide_salaries_in_hr", False, "0")]

    # Column already present (create_all-built database) -> upgrade no-ops.
    calls.clear()
    mod.inspect = lambda bind: _FakeInspector(
        tables={"business_settings"}, columns={"id", "hide_salaries_in_hr"}
    )
    mod.upgrade()
    assert calls == []

    # Downgrade drops the column when present, no-ops when absent.
    mod.inspect = lambda bind: _FakeInspector(
        tables={"business_settings"}, columns={"id", "hide_salaries_in_hr"}
    )
    mod.downgrade()
    assert calls == [("drop", "business_settings", "hide_salaries_in_hr")]

    calls.clear()
    mod.inspect = lambda bind: _FakeInspector(
        tables={"business_settings"}, columns={"id"}
    )
    mod.downgrade()
    assert calls == []
