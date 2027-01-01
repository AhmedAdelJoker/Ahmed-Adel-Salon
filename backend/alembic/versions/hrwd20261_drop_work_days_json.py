"""Drop employees.work_days_json after backfilling working-hour rows.

The per-employee `employee_working_hours` table has been the schedule
source of truth since 7c1d9e2a4b6f backfilled it from this column; the JSON
remained only as the absence service's fallback for employees that backfill
could not reach. This migration repeats that backfill for any stragglers —
same rules as the original: JSON days are Python weekday() ints, times come
from the salon's `business_settings.working_hours` per weekday (defaulting
09:00-22:00, skipping salon-closed days), employees who already have rows
are untouched — then drops the column. An employee with no rows at all
keeps the absence service's salon default (all days except Friday), exactly
as when the JSON was unset.

Revision ID: hrwd20261
Revises: hrcols20261
"""

import json

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "hrwd20261"
down_revision = "hrcols20261"
branch_labels = None
depends_on = None


_PYTHON_DOW_NAMES = [
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
]


def _tables(bind) -> set[str]:
    return set(inspect(bind).get_table_names())


def _parse_json_maybe(raw):
    if raw is None or isinstance(raw, (dict, list)):
        return raw
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return None


def _parse_days(raw) -> list[int]:
    parsed = _parse_json_maybe(raw)
    if not isinstance(parsed, list):
        return []
    days = []
    for value in parsed:
        try:
            day = int(value)
        except (TypeError, ValueError):
            continue
        if 0 <= day <= 6 and day not in days:
            days.append(day)
    return days


def _salon_times_by_weekday(bind) -> dict[int, tuple[str, str] | None]:
    """{python weekday: (open, close) or None when the salon is closed}."""
    if "business_settings" not in _tables(bind):
        return {}
    row = bind.execute(
        sa.text("SELECT working_hours FROM business_settings LIMIT 1")
    ).fetchone()
    if not row:
        return {}
    hours = _parse_json_maybe(row[0])
    if not isinstance(hours, dict):
        return {}
    result: dict[int, tuple[str, str] | None] = {}
    for dow, name in enumerate(_PYTHON_DOW_NAMES):
        cfg = hours.get(name)
        if not isinstance(cfg, dict):
            continue
        if cfg.get("is_open") is False:
            result[dow] = None
        else:
            result[dow] = (str(cfg.get("open_time") or "09:00"), str(cfg.get("close_time") or "22:00"))
    return result


def _backfill_working_hours(bind) -> None:
    if "employees" not in _tables(bind) or "employee_working_hours" not in _tables(bind):
        return
    columns = {c["name"] for c in inspect(bind).get_columns("employees")}
    if "work_days_json" not in columns:
        return
    times = _salon_times_by_weekday(bind)
    existing = {
        row[0]
        for row in bind.execute(
            sa.text("SELECT DISTINCT employee_id FROM employee_working_hours")
        ).fetchall()
    }
    rows = bind.execute(
        sa.text("SELECT id, work_days_json FROM employees WHERE work_days_json IS NOT NULL")
    ).fetchall()
    insert_sql = sa.text(
        "INSERT INTO employee_working_hours "
        "(employee_id, day_of_week, start_time, end_time, is_active) "
        "VALUES (:employee_id, :day_of_week, :start_time, :end_time, :is_active)"
    )
    inserted = 0
    for employee_id, raw_days in rows:
        if employee_id in existing:
            continue
        for dow in _parse_days(raw_days):
            window = times.get(dow, ("09:00", "22:00"))
            if window is None:
                continue  # salon closed that weekday — absence logic skips it anyway
            bind.execute(
                insert_sql,
                {
                    "employee_id": employee_id,
                    "day_of_week": dow,
                    "start_time": window[0],
                    "end_time": window[1],
                    "is_active": True,
                },
            )
            inserted += 1
    if inserted:
        print(f"  + backfilled {inserted} employee_working_hours row(s) from work_days_json")


def upgrade() -> None:
    bind = op.get_bind()
    _backfill_working_hours(bind)
    columns = {c["name"] for c in inspect(bind).get_columns("employees")} if "employees" in _tables(bind) else set()
    if "work_days_json" in columns:
        op.drop_column("employees", "work_days_json")


def downgrade() -> None:
    columns = {c["name"] for c in inspect(op.get_bind()).get_columns("employees")}
    if "work_days_json" not in columns:
        op.add_column("employees", sa.Column("work_days_json", sa.JSON(), nullable=True))
