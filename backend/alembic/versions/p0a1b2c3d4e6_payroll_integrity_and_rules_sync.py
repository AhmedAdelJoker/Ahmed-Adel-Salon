"""Payroll integrity + financial-rules mirror sync.

Revision ID: p0a1b2c3d4e6
Revises: p0a1b2c3d4e5

Three data-integrity gaps the six-page audit found, closed in one guarded
migration (every step checks what already exists, so re-runs and partially
migrated databases are safe):

1. `payroll_records.status` was a free string with no CHECK. Unknown values
   are normalised to `draft` (visible, recalculable) and the five lifecycle
   values the code writes are enforced.
2. `payroll_records.discharge_id` had no foreign key (the historical
   migration added the column bare), and discharge items had no uniqueness:
   the same employee could appear twice on one sheet and the discharge
   payment would fail — or worse, double-pay. Orphan links are nulled,
   duplicate items keep the lowest id, then the FK and unique indexes land.
3. The financial-rules backfill copied the JSON policy without syncing the
   mirrored engine columns (`tax_rate`, discount limit, payment rails), so
   the UI could display a VAT rate the invoice engine never applied. The
   singleton settings row is re-synced from its stored JSON here.
"""

import json
from decimal import Decimal

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "p0a1b2c3d4e6"
down_revision = "p0a1b2c3d4e5"
branch_labels = None
depends_on = None

PAYROLL_STATUSES = ("draft", "calculated", "audited", "paid", "cancelled")
STATUS_CHECK_NAME = "ck_payroll_records_status"
DISCHARGE_FK_NAME = "fk_payroll_records_discharge_id"
ITEM_EMPLOYEE_INDEX = "uq_discharge_items_discharge_employee"
ITEM_RECORD_INDEX = "uq_discharge_items_payroll_record"


def _table_names(bind) -> set[str]:
    return set(inspect(bind).get_table_names())


def _column_names(bind, table_name: str) -> set[str]:
    return {c["name"] for c in inspect(bind).get_columns(table_name)}


def _index_names(bind, table_name: str) -> set[str]:
    return {idx["name"] for idx in inspect(bind).get_indexes(table_name)}


def _sync_settings_row(bind) -> None:
    """Mirror stored financial-rule JSON into the engine columns."""
    if "business_settings" not in _table_names(bind):
        return
    columns = _column_names(bind, "business_settings")
    if "financial_rules" not in columns:
        return
    rows = bind.execute(
        sa.text("SELECT id, financial_rules FROM business_settings")
    ).fetchall()
    for row_id, raw_rules in rows:
        if raw_rules is None:
            continue
        rules = raw_rules
        if isinstance(rules, str):
            try:
                rules = json.loads(rules)
            except (TypeError, ValueError):
                continue
        if not isinstance(rules, dict):
            continue

        def _bool(key, default):
            value = rules.get(key, default)
            if isinstance(value, bool):
                return value
            if isinstance(value, str):
                return value.strip().lower() in ("true", "1", "yes", "on")
            return bool(value)

        def _decimal(key, default):
            try:
                return Decimal(str(rules.get(key, default) or 0))
            except Exception:
                return Decimal(str(default))

        methods = rules.get("enabledPaymentMethods") or {}
        if not isinstance(methods, dict):
            methods = {}
        updates = {}
        # Strings, not Decimals: raw text() SQL carries no type information,
        # and the SQLite driver rejects Decimal bindings while PostgreSQL
        # happily casts the literal into the numeric column.
        if "tax_rate" in columns:
            updates["tax_rate"] = str(_decimal("taxRate", 0))
        if "cashier_discount_limit_type" in columns:
            updates["cashier_discount_limit_type"] = "percent"
        if "cashier_discount_limit_value" in columns:
            updates["cashier_discount_limit_value"] = str(_decimal("cashierDiscountLimit", 50))
        if "shift_auto_close_grace_period" in columns:
            try:
                updates["shift_auto_close_grace_period"] = int(
                    rules.get("shiftAutoCloseGracePeriod", 30) or 0
                )
            except (TypeError, ValueError):
                updates["shift_auto_close_grace_period"] = 30
        if "allow_cash" in columns:
            updates["allow_cash"] = _bool("cash", True) if "cash" in methods else bool(methods.get("cash", True))
        if "allow_bank_card" in columns:
            updates["allow_bank_card"] = bool(methods.get("card", True)) or bool(methods.get("mada", False))
        if "allow_vodafone_cash" in columns:
            updates["allow_vodafone_cash"] = bool(methods.get("wallet", True))
        if "allow_instapay" in columns:
            updates["allow_instapay"] = bool(methods.get("instapay", True))
        if updates:
            assignments = ", ".join(f"{col} = :{col}" for col in updates)
            bind.execute(
                sa.text(f"UPDATE business_settings SET {assignments} WHERE id = :row_id"),
                {"row_id": row_id, **updates},
            )


def upgrade() -> None:
    bind = op.get_bind()
    tables = _table_names(bind)

    if "payroll_records" in tables and "status" in _column_names(bind, "payroll_records"):
        placeholders = ", ".join(f"'{status}'" for status in PAYROLL_STATUSES)
        op.execute(
            "UPDATE payroll_records SET status = 'draft' "
            f"WHERE status IS NULL OR status NOT IN ({placeholders})"
        )
        existing_checks = {
            chk["name"] for chk in inspect(bind).get_check_constraints("payroll_records")
        }
        if STATUS_CHECK_NAME not in existing_checks:
            expression = (
                "status IN ('draft', 'calculated', 'audited', 'paid', 'cancelled')"
            )
            if bind.dialect.name == "postgresql":
                op.create_check_constraint(STATUS_CHECK_NAME, "payroll_records", expression)
            else:
                with op.batch_alter_table("payroll_records") as batch_op:
                    batch_op.create_check_constraint(STATUS_CHECK_NAME, expression)

        columns = _column_names(bind, "payroll_records")
        if "period_month" in columns:
            op.execute(
                "UPDATE payroll_records SET period_month = 1 WHERE period_month < 1"
            )
            op.execute(
                "UPDATE payroll_records SET period_month = 12 WHERE period_month > 12"
            )
            existing_checks = {
                chk["name"] for chk in inspect(bind).get_check_constraints("payroll_records")
            }
            if "ck_payroll_records_period_month" not in existing_checks:
                if bind.dialect.name == "postgresql":
                    op.create_check_constraint(
                        "ck_payroll_records_period_month",
                        "payroll_records",
                        "period_month BETWEEN 1 AND 12",
                    )
                else:
                    with op.batch_alter_table("payroll_records") as batch_op:
                        batch_op.create_check_constraint(
                            "ck_payroll_records_period_month",
                            "period_month BETWEEN 1 AND 12",
                        )

    if "salary_discharge_items" in tables:
        columns = _column_names(bind, "salary_discharge_items")
        if {"discharge_id", "employee_id", "id"} <= columns:
            # Duplicate lines for one employee on one sheet would double-pay
            # or fail the whole discharge payment; keep the earliest line.
            op.execute(
                "DELETE FROM salary_discharge_items WHERE id NOT IN ("
                "SELECT MIN(id) FROM salary_discharge_items "
                "GROUP BY discharge_id, employee_id)"
            )
            indexes = _index_names(bind, "salary_discharge_items")
            if ITEM_EMPLOYEE_INDEX not in indexes:
                op.create_index(
                    ITEM_EMPLOYEE_INDEX,
                    "salary_discharge_items",
                    ["discharge_id", "employee_id"],
                    unique=True,
                )
        if {"payroll_record_id", "id"} <= columns:
            op.execute(
                "DELETE FROM salary_discharge_items WHERE payroll_record_id IS NOT NULL "
                "AND id NOT IN ("
                "SELECT MIN(id) FROM salary_discharge_items "
                "WHERE payroll_record_id IS NOT NULL GROUP BY payroll_record_id)"
            )
            indexes = _index_names(bind, "salary_discharge_items")
            if ITEM_RECORD_INDEX not in indexes:
                op.create_index(
                    ITEM_RECORD_INDEX,
                    "salary_discharge_items",
                    ["payroll_record_id"],
                    unique=True,
                )

    if (
        "payroll_records" in tables
        and "salary_discharges" in tables
        and "discharge_id" in _column_names(bind, "payroll_records")
    ):
        op.execute(
            "UPDATE payroll_records SET discharge_id = NULL "
            "WHERE discharge_id IS NOT NULL AND discharge_id NOT IN "
            "(SELECT id FROM salary_discharges)"
        )
        existing_fks = {
            fk.get("name")
            for fk in inspect(bind).get_foreign_keys("payroll_records")
        }
        references_discharge = any(
            fk.get("referred_table") == "salary_discharges"
            and fk.get("constrained_columns") == ["discharge_id"]
            for fk in inspect(bind).get_foreign_keys("payroll_records")
        )
        if not references_discharge:
            if bind.dialect.name == "postgresql":
                op.create_foreign_key(
                    DISCHARGE_FK_NAME,
                    "payroll_records",
                    "salary_discharges",
                    ["discharge_id"],
                    ["id"],
                )
            else:
                with op.batch_alter_table("payroll_records") as batch_op:
                    batch_op.create_foreign_key(
                        DISCHARGE_FK_NAME,
                        "salary_discharges",
                        ["discharge_id"],
                        ["id"],
                    )

    _sync_settings_row(bind)


def downgrade() -> None:
    bind = op.get_bind()
    tables = _table_names(bind)

    if "payroll_records" in tables:
        if bind.dialect.name == "postgresql":
            existing_fks = {
                fk.get("name")
                for fk in inspect(bind).get_foreign_keys("payroll_records")
            }
            if DISCHARGE_FK_NAME in existing_fks:
                op.drop_constraint(DISCHARGE_FK_NAME, "payroll_records", type_="foreignkey")
            existing_checks = {
                chk["name"] for chk in inspect(bind).get_check_constraints("payroll_records")
            }
            for check_name in (STATUS_CHECK_NAME, "ck_payroll_records_period_month"):
                if check_name in existing_checks:
                    op.drop_constraint(check_name, "payroll_records", type_="check")
        else:
            with op.batch_alter_table("payroll_records") as batch_op:
                existing_fks = {
                    fk.get("name")
                    for fk in inspect(bind).get_foreign_keys("payroll_records")
                }
                if DISCHARGE_FK_NAME in existing_fks:
                    batch_op.drop_constraint(DISCHARGE_FK_NAME, type_="foreignkey")
                existing_checks = {
                    chk["name"] for chk in inspect(bind).get_check_constraints("payroll_records")
                }
                for check_name in (STATUS_CHECK_NAME, "ck_payroll_records_period_month"):
                    if check_name in existing_checks:
                        batch_op.drop_constraint(check_name, type_="check")

    if "salary_discharge_items" in tables:
        indexes = _index_names(bind, "salary_discharge_items")
        for name in (ITEM_EMPLOYEE_INDEX, ITEM_RECORD_INDEX):
            if name in indexes:
                op.drop_index(name, table_name="salary_discharge_items")
