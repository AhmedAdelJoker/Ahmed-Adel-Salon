"""Phase 1 hardening: indexes, uniques, checks, offers archive, hours backfill.

Revision ID: 7c1d9e2a4b6f
Revises: f9f1d5e6b7c2

Closes the database layer of docs/report-seven-pages-audit.md section 6:

* Indexes the models never declared (so create_all databases silently
  lacked the c4d7e9f1a3b5 set): presence (employee, created_at), penalties
  (employee, date, source), documents (employee, expiry), payroll period,
  adjustment status, link-table lookups, employees job title. Creates are
  guarded — a migrated database that already has an index skips it.
* Uniques the API already assumes: employee phone / national id (retried
  after legacy dedup, same contract as a3c8e2f5d9b1), one working-hours
  row per employee per weekday, one time-off row per employee per day,
  one absence penalty per employee per day (partial index), one line per
  product/service inside a bundle and inside a service recipe, unique
  product SKU. Enforced as unique indexes — SQLite cannot ADD a
  constraint to a live table, and enforcement is identical.
* CHECKs: leave date order, inventory movement vocabulary, non-negative
  product money/weight/alerts, positive link quantities.
* offers.is_archived (+ archived_at): deleting a sold bundle used to 500
  on invoice_items.offer_id; the row now archives instead.
* employee_working_hours weekday convention: rows were written Sunday=0
  (barber.py) but read as Python weekday() (Monday=0) by the late engine,
  so per-employee hours applied to the wrong day. Existing rows convert
  Sunday->Python here, and employees whose days live only in
  work_days_json are backfilled (salon hours per weekday) so every reader
  resolves through the one table (JSON remains as a read fallback).

Pre-clean is deliberately narrow: duplicate link rows (keep lowest id),
non-positive link quantities (they deducted nothing), negative product
money (clamped), inverted leave ranges (collapsed to the start date).
Downgrade drops the schema changes; data cleanups and the hours backfill
are not reversible and are documented as such.
"""

import json

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "7c1d9e2a4b6f"
down_revision = "f9f1d5e6b7c2"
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


def _indexes(bind, table: str) -> dict:
    if table not in _tables(bind):
        return {}
    return {idx["name"]: idx for idx in inspect(bind).get_indexes(table)}


def _columns(bind, table: str) -> set[str]:
    if table not in _tables(bind):
        return set()
    return {c["name"] for c in inspect(bind).get_columns(table)}


def _ensure_index(bind, name, table, columns, unique=False, skip_on_unique_fail=False, **kw):
    if table not in _tables(bind):
        return
    if not set(columns) <= _columns(bind, table):
        return
    if name in _indexes(bind, table):
        return
    try:
        op.create_index(name, table, list(columns), unique=unique, **kw)
    except Exception as exc:
        if unique and skip_on_unique_fail:
            print(f"  ! skipped {name} on {table}: {exc} (data still violates the unique)")
            return
        raise
    print(f"  + {name} on {table}({', '.join(columns)}){' UNIQUE' if unique else ''}")


def _drop_index(bind, name, table):
    if name in _indexes(bind, table):
        op.drop_index(name, table_name=table)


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


def _preclean(bind) -> None:
    tables = _tables(bind)

    def ex(sql: str, table: str) -> None:
        if table in tables:
            op.execute(sa.text(sql))

    # Link tables: drop non-positive quantities (they deducted nothing and
    # priced at zero), then collapse duplicates keeping the lowest id.
    ex("DELETE FROM offer_products WHERE quantity IS NULL OR quantity <= 0", "offer_products")
    ex(
        "DELETE FROM offer_products WHERE id NOT IN "
        "(SELECT MIN(id) FROM offer_products GROUP BY offer_id, product_id)",
        "offer_products",
    )
    ex(
        "DELETE FROM offer_services WHERE id NOT IN "
        "(SELECT MIN(id) FROM offer_services GROUP BY offer_id, service_id)",
        "offer_services",
    )
    ex("DELETE FROM service_products WHERE amount_used IS NULL OR amount_used <= 0", "service_products")
    ex(
        "DELETE FROM service_products WHERE id NOT IN "
        "(SELECT MIN(id) FROM service_products GROUP BY service_id, product_id)",
        "service_products",
    )
    ex(
        "DELETE FROM employee_working_hours WHERE id NOT IN "
        "(SELECT MIN(id) FROM employee_working_hours GROUP BY employee_id, day_of_week)",
        "employee_working_hours",
    )
    ex(
        "DELETE FROM employee_time_off WHERE id NOT IN "
        "(SELECT MIN(id) FROM employee_time_off GROUP BY employee_id, off_date)",
        "employee_time_off",
    )
    ex(
        "DELETE FROM attendance_penalties WHERE source = 'absence' AND id NOT IN "
        "(SELECT MIN(id) FROM attendance_penalties WHERE source = 'absence' "
        "GROUP BY employee_id, date)",
        "attendance_penalties",
    )

    # Employees: empty national ids become NULL (exempt from the unique),
    # duplicate recorded ids lose all but the earliest row, duplicate phones
    # keep the earliest row and suffix the rest so the number stays visible
    # for manual correction instead of being silently rewritten.
    ex("UPDATE employees SET national_id = NULL WHERE national_id = ''", "employees")
    ex(
        "UPDATE employees SET national_id = NULL WHERE national_id IS NOT NULL AND id NOT IN "
        "(SELECT MIN(id) FROM employees WHERE national_id IS NOT NULL GROUP BY national_id)",
        "employees",
    )
    ex(
        "UPDATE employees SET phone_primary = phone_primary || '#' || CAST(id AS TEXT) "
        "WHERE id NOT IN (SELECT MIN(id) FROM employees GROUP BY phone_primary)",
        "employees",
    )

    # Products: empty SKUs become NULL, duplicates keep the earliest row,
    # negative money/weight/alert values are clamped to the only sane value.
    ex("UPDATE products SET sku = NULL WHERE sku = ''", "products")
    ex(
        "UPDATE products SET sku = NULL WHERE sku IS NOT NULL AND id NOT IN "
        "(SELECT MIN(id) FROM products WHERE sku IS NOT NULL GROUP BY sku)",
        "products",
    )
    ex("UPDATE products SET cost_price = 0 WHERE cost_price < 0", "products")
    ex("UPDATE products SET sell_price = NULL WHERE sell_price < 0", "products")
    ex("UPDATE products SET weight = NULL WHERE weight < 0", "products")
    ex("UPDATE products SET min_quantity_alert = 0 WHERE min_quantity_alert < 0", "products")

    ex(
        "UPDATE leave_requests SET end_date = start_date WHERE end_date < start_date",
        "leave_requests",
    )


def _convert_weekday_convention(bind) -> None:
    """employee_working_hours.day_of_week: Sunday=0 rows -> Python weekday()."""
    if "employee_working_hours" not in _tables(bind):
        return
    op.execute(
        sa.text(
            "UPDATE employee_working_hours SET day_of_week = (day_of_week + 6) % 7 "
            "WHERE day_of_week BETWEEN 0 AND 6"
        )
    )


def _backfill_working_hours(bind) -> None:
    if "employees" not in _tables(bind) or "employee_working_hours" not in _tables(bind):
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


# (name, table, columns, unique) — created when missing, skipped when present.
_INDEXES = (
    ("ix_employees_status_active", "employees", ("status", "is_active"), False),
    ("ix_employees_job_title", "employees", ("job_title",), False),
    ("ix_employees_phone_primary_unique", "employees", ("phone_primary",), True),
    ("ix_employees_national_id_unique", "employees", ("national_id",), True),
    ("ix_presence_employee_created", "employee_presence_logs", ("employee_id", "created_at"), False),
    ("ix_penalties_employee_date_source", "attendance_penalties", ("employee_id", "date", "source"), False),
    ("ix_documents_employee", "employee_documents", ("employee_id",), False),
    ("ix_documents_expiry", "employee_documents", ("expiry_date",), False),
    ("uq_employee_working_hours_employee_day", "employee_working_hours", ("employee_id", "day_of_week"), True),
    ("uq_employee_time_off_employee_date", "employee_time_off", ("employee_id", "off_date"), True),
    ("ix_leaves_employee_start", "leave_requests", ("employee_id", "start_date"), False),
    ("ix_payroll_period", "payroll_records", ("period_year", "period_month"), False),
    ("ix_invoice_adjustments_status", "invoice_adjustment_requests", ("status",), False),
    ("ix_offers_active_public", "offers", ("is_active", "is_public"), False),
    ("uq_offer_products_offer_product", "offer_products", ("offer_id", "product_id"), True),
    ("ix_offer_products_product", "offer_products", ("product_id",), False),
    ("uq_offer_services_offer_service", "offer_services", ("offer_id", "service_id"), True),
    ("ix_offer_services_service", "offer_services", ("service_id",), False),
    ("uq_service_products_service_product", "service_products", ("service_id", "product_id"), True),
    ("ix_service_products_service", "service_products", ("service_id",), False),
    ("ix_service_products_product", "service_products", ("product_id",), False),
    ("ix_session_products_session", "session_products", ("session_id",), False),
    ("ix_session_products_product", "session_products", ("product_id",), False),
    ("ix_products_category", "products", ("category",), False),
    ("ix_products_archived", "products", ("is_archived",), False),
    ("ix_inventory_logs_product_created", "inventory_logs", ("product_id", "created_at"), False),
    ("ix_inventory_logs_created_at", "inventory_logs", ("created_at",), False),
    ("ix_inventory_logs_type", "inventory_logs", ("type",), False),
    ("ix_inventory_logs_product_id", "inventory_logs", ("product_id",), False),
)

_CHECKS = (
    ("products", "ck_products_cost_nonnegative", "cost_price >= 0"),
    ("products", "ck_products_sell_nonnegative", "sell_price IS NULL OR sell_price >= 0"),
    ("products", "ck_products_weight_nonnegative", "weight IS NULL OR weight >= 0"),
    ("products", "ck_products_min_alert_nonnegative", "min_quantity_alert >= 0"),
    (
        "inventory_logs",
        "ck_inventory_logs_type",
        "type IN ('add', 'remove', 'adjust', 'auto_from_session')",
    ),
    ("offer_products", "ck_offer_products_quantity_positive", "quantity > 0"),
    ("service_products", "ck_service_products_amount_positive", "amount_used > 0"),
    ("leave_requests", "ck_leave_dates_order", "end_date >= start_date"),
)


def upgrade() -> None:
    bind = op.get_bind()

    _preclean(bind)
    _convert_weekday_convention(bind)
    _backfill_working_hours(bind)

    # offers archive columns (guarded: a create_all-stamped database built
    # after the model change already has them).
    offer_columns = _columns(bind, "offers")
    if offer_columns:
        if "is_archived" not in offer_columns:
            op.add_column(
                "offers",
                sa.Column(
                    "is_archived", sa.Boolean(), nullable=False, server_default=sa.false()
                ),
            )
        if "archived_at" not in offer_columns:
            op.add_column(
                "offers",
                sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
            )

    # SKU: an older migration created ix_products_sku non-unique. Replace it
    # with the unique index the model now declares (data precleaned above).
    sku_index = _indexes(bind, "products").get("ix_products_sku")
    if sku_index is not None and not sku_index.get("unique"):
        op.drop_index("ix_products_sku", table_name="products")
    _ensure_index(bind, "ix_products_sku", "products", ["sku"], unique=True)

    for name, table, columns, unique in _INDEXES:
        _ensure_index(bind, name, table, columns, unique=unique, skip_on_unique_fail=True)

    # The absence-day partial unique (one absence penalty per employee/day).
    _ensure_index(
        bind,
        "uq_penalties_absence_employee_day",
        "attendance_penalties",
        ["employee_id", "date"],
        unique=True,
        skip_on_unique_fail=True,
        sqlite_where=sa.text("source = 'absence'"),
        postgresql_where=sa.text("source = 'absence'"),
    )

    # CHECK constraints need a table rebuild on SQLite — batch_alter_table
    # handles both engines. Guard on existing constraint names: c9fe786b61e8
    # creates tables from current model metadata, which already carries
    # these CHECKs — on PostgreSQL a blind re-create fails with
    # DuplicateObject (SQLite's batch rebuild silently dedupes instead).
    tables = _tables(bind)
    checks_by_table: dict[str, list[tuple[str, str]]] = {}
    for table, name, expression in _CHECKS:
        checks_by_table.setdefault(table, []).append((name, expression))
    for table, checks in checks_by_table.items():
        if table not in tables:
            continue
        existing_checks = {
            c["name"] for c in inspect(bind).get_check_constraints(table)
        }
        pending = [(n, e) for n, e in checks if n not in existing_checks]
        if not pending:
            continue
        with op.batch_alter_table(table) as batch_op:
            for name, expression in pending:
                batch_op.create_check_constraint(name, expression)


def downgrade() -> None:
    bind = op.get_bind()
    tables = _tables(bind)

    checks_by_table: dict[str, list[str]] = {}
    for table, name, _expression in _CHECKS:
        checks_by_table.setdefault(table, []).append(name)
    for table, names in checks_by_table.items():
        if table not in tables:
            continue
        existing_checks = {
            c["name"] for c in inspect(bind).get_check_constraints(table)
        }
        pending = [name for name in names if name in existing_checks]
        if not pending:
            continue
        with op.batch_alter_table(table) as batch_op:
            for name in pending:
                batch_op.drop_constraint(name, type_="check")

    _drop_index(bind, "uq_penalties_absence_employee_day", "attendance_penalties")
    for name, table, _columns_, _unique in reversed(_INDEXES):
        _drop_index(bind, name, table)
    _drop_index(bind, "ix_products_sku", "products")

    offer_columns = _columns(bind, "offers")
    if "archived_at" in offer_columns:
        op.drop_column("offers", "archived_at")
    if "is_archived" in offer_columns:
        op.drop_column("offers", "is_archived")

    # Reverse the weekday conversion. Rows backfilled during upgrade cannot
    # be told apart from converted ones; they stay (documented above).
    if "employee_working_hours" in tables:
        op.execute(
            sa.text(
                "UPDATE employee_working_hours SET day_of_week = (day_of_week + 1) % 7 "
                "WHERE day_of_week BETWEEN 0 AND 6"
            )
        )
