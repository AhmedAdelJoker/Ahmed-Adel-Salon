"""Phase 5 financial polish: dedicated rules version + cashier default.

1. Add business_settings.financial_rules_version (dedicated optimistic
   lock counter for the financial-rules document, decoupled from the
   shared settings version) backfilled from the current shared version
   so in-flight editors keep the version they already read.
2. Align the cashier discount column default with the policy default
   (50, was 10): rows that never saved financial rules enforced 10%
   at the till while every policy display computed 50%. Backfill only
   those never-saved rows still carrying the old default.

Revision ID: phase5fin20261
Revises: defpay20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "phase5fin20261"
down_revision = "defpay20261"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    # Legacy-stamped minimal databases may not have business_settings at all
    # (see test_migrate_on_startup_stamps_then_upgrades_legacy); the column
    # work is meaningless without the table, so skip instead of failing.
    if "business_settings" not in inspect(bind).get_table_names():
        return
    columns = {c["name"] for c in inspect(bind).get_columns("business_settings")}
    with op.batch_alter_table("business_settings") as batch_op:
        if "financial_rules_version" not in columns:
            batch_op.add_column(
                sa.Column(
                    "financial_rules_version",
                    sa.Integer(),
                    nullable=False,
                    server_default="1",
                )
            )
        batch_op.alter_column(
            "cashier_discount_limit_value",
            existing_type=sa.Numeric(10, 2),
            server_default="50",
        )
    bind.execute(
        sa.text(
            "UPDATE business_settings SET financial_rules_version = version "
            "WHERE financial_rules_version = 1 AND version <> 1"
        )
    )
    bind.execute(
        sa.text(
            "UPDATE business_settings SET cashier_discount_limit_value = 50 "
            "WHERE financial_rules IS NULL AND cashier_discount_limit_value = 10"
        )
    )


def downgrade() -> None:
    bind = op.get_bind()
    if "business_settings" not in inspect(bind).get_table_names():
        return
    columns = {c["name"] for c in inspect(bind).get_columns("business_settings")}
    with op.batch_alter_table("business_settings") as batch_op:
        batch_op.alter_column(
            "cashier_discount_limit_value",
            existing_type=sa.Numeric(10, 2),
            server_default=None,
        )
        if "financial_rules_version" in columns:
            batch_op.drop_column("financial_rules_version")
