"""Second-phone normalization: column + backfill for customers.

``second_phone`` was stored raw with no normalized form, so POS/search
resolution matching stored spellings silently missed the same number in
another form (+20..., spaces, dashes) and resolved the customer as new
at the till. ``second_phone_norm`` carries the same digits-only,
+20-folded value as ``phone_norm`` (see migration c9f1d5e6b7c2), and the
model listeners keep it maintained on insert/update.

Idempotent and inspect-first, like the cutover repairs before it: safe
on fresh, Alembic-managed, and legacy databases. The backfill mirrors
``normalize_phone`` in app/models/customer.py exactly ( +20 / 0020 /
12-digit-20 folding ), applied row-wise in Python because the folding
rules are not expressible portably in SQL. Downgrade drops the column.

Revision ID: secph20261
Revises: drftfix20261
"""

import re

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "secph20261"
down_revision = "drftfix20261"
branch_labels = None
depends_on = None


def _normalize_phone(phone) -> str:
    """Mirror of app.models.customer.normalize_phone (keep in sync)."""
    raw = str(phone or "").strip()
    digits = re.sub(r"\D", "", raw)
    if raw.startswith("+20") and digits.startswith("20"):
        return "0" + digits[2:]
    if digits.startswith("0020"):
        return "0" + digits[4:]
    if digits.startswith("20") and len(digits) == 12:
        return "0" + digits[2:]
    return digits


def _bind():
    return op.get_bind()


def _has_column(table_name: str, column_name: str) -> bool:
    return column_name in {
        c["name"] for c in inspect(_bind()).get_columns(table_name)
    }


def upgrade() -> None:
    bind = _bind()
    if "customers" not in inspect(bind).get_table_names():
        return
    if not _has_column("customers", "second_phone_norm"):
        op.add_column(
            "customers",
            sa.Column("second_phone_norm", sa.String(length=30), nullable=True),
        )
    # Index for the resolution lookups (non-unique by design: a household
    # may share a number; primary==second collisions are merge
    # suggestions, not violations).
    bind.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_customers_second_phone_norm "
            "ON customers (second_phone_norm)"
        )
    )

    if not _has_column("customers", "second_phone"):
        return

    rows = bind.execute(
        sa.text("SELECT customer_id, second_phone FROM customers")
    ).fetchall()
    for customer_id, second_phone in rows:
        if not second_phone:
            continue
        bind.execute(
            sa.text(
                "UPDATE customers SET second_phone_norm = :norm "
                "WHERE customer_id = :cid"
            ),
            {"norm": _normalize_phone(second_phone), "cid": customer_id},
        )


def downgrade() -> None:
    bind = _bind()
    bind.execute(sa.text("DROP INDEX IF EXISTS ix_customers_second_phone_norm"))
    if "customers" in inspect(bind).get_table_names() and _has_column(
        "customers", "second_phone_norm"
    ):
        op.drop_column("customers", "second_phone_norm")
