"""Retire the EGP amount mode for the cashier discount cap.

The financial-rules page owns the cap as a percent, and the settings
UI already renders it read-only with a link there. Rows still carrying
a non-percent type are converted to percent using the stored policy
value when one exists (else the policy default 50), so the till and
the rules page can never disagree on what the number means again.

Revision ID: phase7fin20261
Revises: paylock20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "phase7fin20261"
down_revision = "paylock20261"
branch_labels = None
depends_on = None

_PERCENT_TYPES = {"percent", "percentage", "pct", "%"}


def upgrade() -> None:
    bind = op.get_bind()
    columns = {c["name"] for c in inspect(bind).get_columns("business_settings")}
    if "cashier_discount_limit_type" not in columns:
        return
    rows = bind.execute(
        sa.text(
            "SELECT id, cashier_discount_limit_type, financial_rules "
            "FROM business_settings"
        )
    ).fetchall()
    for row_id, limit_type, stored in rows:
        if str(limit_type or "percent").strip().lower() in _PERCENT_TYPES:
            continue
        value = 50
        if isinstance(stored, dict):
            try:
                candidate = float(stored.get("cashierDiscountLimit"))
            except (TypeError, ValueError):
                candidate = None
            if candidate is not None and 0 <= candidate <= 100:
                value = candidate
        bind.execute(
            sa.text(
                "UPDATE business_settings "
                "SET cashier_discount_limit_type = 'percent', "
                "cashier_discount_limit_value = :v WHERE id = :id"
            ),
            {"v": value, "id": row_id},
        )


def downgrade() -> None:
    # One-way semantic retirement: percent rows stay percent.
    pass
