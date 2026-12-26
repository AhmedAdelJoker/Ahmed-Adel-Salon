"""Inventory integrity: audit columns, business_date, and check constraints.

Adds ``updated_at``/``version`` to products and offers, ``business_date``
(salon calendar day) to inventory_logs, supporting indexes, and database
check constraints for the invariants the API already enforces (non-negative
quantity/prices, offer date window, offer price within a positive basis).

Inspect-first and idempotent like the cutover migrations before it: safe on
fresh, Alembic-managed, and legacy databases. Check constraints are only
created when the existing rows already satisfy them; a database with
historical violations keeps running and the migration warns instead of
blocking startup — repair those rows, then add the named constraints.

Revision ID: invint20261
Revises: secph20261
"""

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "invint20261"
down_revision = "secph20261"
branch_labels = None
depends_on = None

_SALON_TZ = ZoneInfo("Africa/Cairo")

_PRODUCT_CONSTRAINTS = [
    ("ck_products_quantity_nonnegative", "quantity >= 0"),
]
_OFFER_CONSTRAINTS = [
    ("ck_offers_offer_price_nonnegative", "offer_price >= 0"),
    (
        "ck_offers_original_price_nonnegative",
        "original_price IS NULL OR original_price >= 0",
    ),
    (
        "ck_offers_discount_nonnegative",
        "discount_percentage IS NULL OR discount_percentage >= 0",
    ),
    (
        "ck_offers_date_window",
        "start_date IS NULL OR end_date IS NULL OR end_date >= start_date",
    ),
    (
        "ck_offers_price_basis",
        "original_price IS NULL OR original_price = 0 OR offer_price <= original_price",
    ),
]


def _bind():
    return op.get_bind()


def _tables():
    return set(inspect(_bind()).get_table_names())


def _column_names(table):
    return {c["name"] for c in inspect(_bind()).get_columns(table)}


def _constraint_names(table):
    try:
        return {c["name"] for c in inspect(_bind()).get_check_constraints(table)}
    except Exception:
        return set()


def _index_names(table):
    try:
        return {i["name"] for i in inspect(_bind()).get_indexes(table)}
    except Exception:
        return set()


def _count(sql):
    return int(_bind().execute(sa.text(sql)).scalar() or 0)


def _add_column_if_missing(table, column):
    if column.name not in _column_names(table):
        op.add_column(table, column)


def _create_index_if_missing(name, table, columns):
    if name not in _index_names(table):
        bind = _bind()
        bind.execute(
            sa.text(
                f"CREATE INDEX IF NOT EXISTS {name} ON {table} ({', '.join(columns)})"
            )
        )


def _add_constraints_if_clean(table, constraints, violation_sql):
    existing = _constraint_names(table)
    pending = [(n, s) for n, s in constraints if n not in existing]
    if not pending:
        return
    violations = _count(violation_sql)
    if violations:
        print(
            f"[invint20261] WARNING: {table} has {violations} row(s) violating "
            f"{[n for n, _ in pending]}; skipping constraint creation. "
            "Repair those rows, then add the constraints manually."
        )
        return
    dialect = _bind().dialect.name
    if dialect == "sqlite":
        with op.batch_alter_table(table) as batch_op:
            for name, sqltext in pending:
                batch_op.create_check_constraint(name, sa.text(sqltext))
    else:
        for name, sqltext in pending:
            op.create_check_constraint(name, table, sqltext)


def _drop_constraints_if_present(table, names):
    existing = _constraint_names(table)
    pending = [n for n in names if n in existing]
    if not pending:
        return
    if _bind().dialect.name == "sqlite":
        with op.batch_alter_table(table) as batch_op:
            for name in pending:
                batch_op.drop_constraint(name, type_="check")
    else:
        for name in pending:
            op.drop_constraint(name, table, type_="check")


def _salon_day(value):
    if value is None:
        return None
    if isinstance(value, str):
        text = value.strip().replace(" ", "T").rstrip("Z")
        try:
            value = datetime.fromisoformat(text)
        except ValueError:
            return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(_SALON_TZ).date()


def upgrade() -> None:
    bind = _bind()
    tables = _tables()

    if "products" in tables:
        # No server_default here: SQLite refuses ADD COLUMN ... DEFAULT
        # CURRENT_TIMESTAMP on a populated table ("non-constant default").
        # Fresh databases get the model default via create_all; migrated
        # rows are backfilled from created_at below and the ORM onupdate
        # maintains the column afterwards.
        _add_column_if_missing(
            "products",
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        _add_column_if_missing(
            "products",
            sa.Column(
                "version",
                sa.Integer(),
                nullable=False,
                server_default=sa.text("1"),
            ),
        )
        if "created_at" in _column_names("products"):
            bind.execute(
                sa.text(
                    "UPDATE products SET updated_at = created_at "
                    "WHERE updated_at IS NULL"
                )
            )
        bind.execute(
            sa.text("UPDATE products SET version = 1 WHERE version IS NULL")
        )
        _add_constraints_if_clean(
            "products",
            _PRODUCT_CONSTRAINTS,
            "SELECT COUNT(*) FROM products WHERE quantity < 0",
        )

    if "offers" in tables:
        _add_column_if_missing(
            "offers",
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        _add_column_if_missing(
            "offers",
            sa.Column(
                "version",
                sa.Integer(),
                nullable=False,
                server_default=sa.text("1"),
            ),
        )
        if "created_at" in _column_names("offers"):
            bind.execute(
                sa.text(
                    "UPDATE offers SET updated_at = created_at "
                    "WHERE updated_at IS NULL"
                )
            )
        bind.execute(sa.text("UPDATE offers SET version = 1 WHERE version IS NULL"))
        _create_index_if_missing("ix_offers_archived_id", "offers", ["is_archived", "id"])
        _add_constraints_if_clean(
            "offers",
            _OFFER_CONSTRAINTS,
            """
            SELECT COUNT(*) FROM offers WHERE
                offer_price < 0
                OR (original_price IS NOT NULL AND original_price < 0)
                OR (discount_percentage IS NOT NULL AND discount_percentage < 0)
                OR (start_date IS NOT NULL AND end_date IS NOT NULL AND end_date < start_date)
                OR (original_price IS NOT NULL AND original_price > 0 AND offer_price > original_price)
            """,
        )

    if "inventory_logs" in tables:
        _add_column_if_missing(
            "inventory_logs",
            sa.Column("business_date", sa.Date(), nullable=True),
        )
        _create_index_if_missing(
            "ix_inventory_logs_business_date", "inventory_logs", ["business_date", "id"]
        )
        _create_index_if_missing(
            "ix_inventory_logs_type_created", "inventory_logs", ["type", "created_at"]
        )
        if "created_at" in _column_names("inventory_logs"):
            rows = bind.execute(
                sa.text(
                    "SELECT id, created_at FROM inventory_logs "
                    "WHERE business_date IS NULL"
                )
            ).fetchall()
            for log_id, created_at in rows:
                day = _salon_day(created_at)
                if day is not None:
                    bind.execute(
                        sa.text(
                            "UPDATE inventory_logs SET business_date = :day "
                            "WHERE id = :id"
                        ),
                        {"day": day, "id": log_id},
                    )


def downgrade() -> None:
    bind = _bind()
    tables = _tables()

    if "products" in tables:
        _drop_constraints_if_present(
            "products", [name for name, _ in _PRODUCT_CONSTRAINTS]
        )
        for column in ("version", "updated_at"):
            if column in _column_names("products"):
                op.drop_column("products", column)

    if "offers" in tables:
        _drop_constraints_if_present(
            "offers", [name for name, _ in _OFFER_CONSTRAINTS]
        )
        bind.execute(sa.text("DROP INDEX IF EXISTS ix_offers_archived_id"))
        for column in ("version", "updated_at"):
            if column in _column_names("offers"):
                op.drop_column("offers", column)

    if "inventory_logs" in tables:
        bind.execute(sa.text("DROP INDEX IF EXISTS ix_inventory_logs_business_date"))
        bind.execute(sa.text("DROP INDEX IF EXISTS ix_inventory_logs_type_created"))
        if "business_date" in _column_names("inventory_logs"):
            op.drop_column("inventory_logs", "business_date")
