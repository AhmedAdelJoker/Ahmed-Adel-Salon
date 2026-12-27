"""Materialized cashbox daily aggregates + backfill.

Creates ``cashbox_daily_aggregates`` (one row per salon-local day,
direction, payment method, type) and backfills it from the live ledger
so month reads can use the fast path immediately. The backfill is
standalone (no app imports): stored timestamps are naive UTC and the
deployment salon timezone is Africa/Cairo — if that ever changes, the
rebuild endpoint recomputes with the application's clock.

Revision ID: cagg20261
Revises: setsec20261
"""

from collections import defaultdict
from datetime import datetime, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "cagg20261"
down_revision = "setsec20261"
branch_labels = None
depends_on = None

_SALON_TZ = ZoneInfo("Africa/Cairo")


def _salon_day(moment):
    if moment is None:
        return None
    if isinstance(moment, str):
        moment = datetime.fromisoformat(moment)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(_SALON_TZ).date()


def upgrade() -> None:
    bind = op.get_bind()
    inspector = inspect(bind)
    if "cashbox_daily_aggregates" not in inspector.get_table_names():
        op.create_table(
            "cashbox_daily_aggregates",
            sa.Column("salon_day", sa.Date(), nullable=False),
            sa.Column("direction", sa.String(length=10), nullable=False),
            sa.Column("payment_method", sa.String(length=50), nullable=False, server_default="cash"),
            sa.Column("type", sa.String(length=50), nullable=False),
            sa.Column("total_amount", sa.Numeric(14, 2), nullable=False, server_default="0"),
            sa.Column("movement_count", sa.Integer(), nullable=False, server_default="0"),
            sa.PrimaryKeyConstraint(
                "salon_day", "direction", "payment_method", "type",
                name="pk_cashbox_daily_aggregates",
            ),
        )
        inspector = inspect(bind)

    existing = bind.execute(sa.text("SELECT COUNT(*) FROM cashbox_daily_aggregates")).scalar()
    if existing:
        return

    buckets: dict = defaultdict(lambda: {"total": Decimal("0"), "count": 0})
    rows = bind.execute(
        sa.text(
            "SELECT transaction_date, direction, payment_method, type, amount "
            "FROM cash_transactions "
            # is_voided is BOOLEAN: SQLite tolerates `= 0`, PostgreSQL rejects
            # `boolean = integer`, so compare as a boolean instead.
            "WHERE is_voided IS NOT TRUE AND transaction_date IS NOT NULL"
        )
    ).fetchall()
    for tx_dt, direction, method, tx_type, amount in rows:
        day = _salon_day(tx_dt)
        if day is None:
            continue
        key = (day, direction, str(method or "cash").lower(), tx_type)
        buckets[key]["total"] += Decimal(str(amount or 0))
        buckets[key]["count"] += 1

    if buckets:
        op.bulk_insert(
            sa.table(
                "cashbox_daily_aggregates",
                sa.column("salon_day", sa.Date),
                sa.column("direction", sa.String),
                sa.column("payment_method", sa.String),
                sa.column("type", sa.String),
                sa.column("total_amount", sa.Numeric(14, 2)),
                sa.column("movement_count", sa.Integer),
            ),
            [
                {
                    "salon_day": day,
                    "direction": direction,
                    "payment_method": method,
                    "type": tx_type,
                    "total_amount": agg["total"].quantize(Decimal("0.01")),
                    "movement_count": agg["count"],
                }
                for (day, direction, method, tx_type), agg in buckets.items()
            ],
        )


def downgrade() -> None:
    bind = op.get_bind()
    if "cashbox_daily_aggregates" in inspect(bind).get_table_names():
        op.drop_table("cashbox_daily_aggregates")
