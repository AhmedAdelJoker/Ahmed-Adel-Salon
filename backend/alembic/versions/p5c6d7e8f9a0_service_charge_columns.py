"""Service charge columns (invoice snapshot + settings mirror).

Revision ID: p5c6d7e8f9a0
Revises: e4f5a6b7c8d9

* `invoices.service_charge_amount` — charge snapshotted at sale time.
* `business_settings.service_charge_rate/_taxable` — mirrors of the
  financial rules so the POS (cashier role, cannot read the owner-only
  rules endpoint) can price the charge line itself.

Guarded by inspector checks; downgrade drops the columns (SQLite via
batch mode).
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "p5c6d7e8f9a0"
down_revision = "e4f5a6b7c8d9"
branch_labels = None
depends_on = None


def _columns(bind, table_name: str) -> set[str]:
    return {col["name"] for col in inspect(bind).get_columns(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    tables = set(inspect(bind).get_table_names())

    if "invoices" in tables and "service_charge_amount" not in _columns(bind, "invoices"):
        op.add_column(
            "invoices",
            sa.Column(
                "service_charge_amount",
                sa.Numeric(10, 2),
                nullable=False,
                server_default="0",
            ),
        )

    if "business_settings" in tables:
        columns = _columns(bind, "business_settings")
        if "service_charge_rate" not in columns:
            op.add_column(
                "business_settings",
                sa.Column(
                    "service_charge_rate",
                    sa.Numeric(5, 2),
                    nullable=False,
                    server_default="0",
                ),
            )
        if "service_charge_taxable" not in columns:
            op.add_column(
                "business_settings",
                sa.Column(
                    "service_charge_taxable",
                    sa.Boolean(),
                    nullable=False,
                    server_default="0",
                ),
            )


def downgrade() -> None:
    bind = op.get_bind()
    tables = set(inspect(bind).get_table_names())
    if "invoices" in tables and "service_charge_amount" in _columns(bind, "invoices"):
        with op.batch_alter_table("invoices") as batch_op:
            batch_op.drop_column("service_charge_amount")
    if "business_settings" in tables:
        columns = _columns(bind, "business_settings")
        with op.batch_alter_table("business_settings") as batch_op:
            if "service_charge_taxable" in columns:
                batch_op.drop_column("service_charge_taxable")
            if "service_charge_rate" in columns:
                batch_op.drop_column("service_charge_rate")
