"""hrwd20261 backfill: legacy work_days_json -> employee_working_hours rows.

The risky part of dropping the column is not the DROP; it is inventing
schedule rows for employees whose days live only in the JSON. The helper
must mirror 7c1d9e2a4b6f exactly: Python-weekday JSON days, salon times per
weekday from business_settings (09:00-22:00 fallback), closed days skipped,
employees who already have rows untouched.
"""

import importlib.util
import json
import pathlib

import sqlalchemy as sa

MIGRATION = (
    pathlib.Path(__file__).resolve().parent.parent
    / "alembic/versions/hrwd20261_drop_work_days_json.py"
)


def _load_migration():
    spec = importlib.util.spec_from_file_location("hrwd20261", MIGRATION)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_backfill_converts_json_days_with_salon_times():
    module = _load_migration()
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn:
        conn.execute(sa.text("CREATE TABLE employees (id INTEGER PRIMARY KEY, work_days_json TEXT)"))
        conn.execute(
            sa.text(
                "CREATE TABLE employee_working_hours ("
                "id INTEGER PRIMARY KEY AUTOINCREMENT, employee_id INTEGER, "
                "day_of_week INTEGER, start_time TEXT, end_time TEXT, is_active BOOLEAN)"
            )
        )
        conn.execute(sa.text("CREATE TABLE business_settings (id INTEGER PRIMARY KEY, working_hours TEXT)"))
        conn.execute(
            sa.text("INSERT INTO business_settings (working_hours) VALUES (:hours)"),
            {
                "hours": json.dumps(
                    {
                        "monday": {"is_open": False},
                        "tuesday": {"open_time": "10:00", "close_time": "20:00"},
                        "wednesday": {},
                    }
                )
            },
        )
        conn.execute(
            sa.text("INSERT INTO employees (id, work_days_json) VALUES (:id, :days)"),
            [
                {"id": 1, "days": "[0, 1, 2]"},   # Mon closed, Tue salon times, Wed defaults
                {"id": 2, "days": "[3]"},          # already scheduled below: untouched
                {"id": 3, "days": None},
                {"id": 4, "days": "not-json"},
                {"id": 5, "days": "[9, -1, 2]"},   # invalid entries filtered, Wed kept
            ],
        )
        conn.execute(
            sa.text(
                "INSERT INTO employee_working_hours (employee_id, day_of_week, start_time, end_time, is_active) "
                "VALUES (2, 3, '09:00', '17:00', 1)"
            )
        )

        module._backfill_working_hours(conn)

        rows = conn.execute(
            sa.text(
                "SELECT employee_id, day_of_week, start_time, end_time "
                "FROM employee_working_hours ORDER BY employee_id, day_of_week"
            )
        ).fetchall()
        assert [tuple(r) for r in rows] == [
            (1, 1, "10:00", "20:00"),
            (1, 2, "09:00", "22:00"),
            (2, 3, "09:00", "17:00"),
            (5, 2, "09:00", "22:00"),
        ]
