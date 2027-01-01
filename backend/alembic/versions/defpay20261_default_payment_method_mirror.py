"""Mirror financial_rules.defaultPaymentMethod onto business_settings.

The till pre-selects the owner's default tender, but cashiers cannot
read the owner-only financial-rules endpoint — same reason tax_rate and
allow_* already live as mirrored columns here. Backfills from the
stored JSON policy when present; guarded so create_all-built databases
that already carry the column are left alone.

Revision ID: defpay20261
Revises: archdrop20261
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect


revision = "defpay20261"
down_revision = "archdrop20261"
branch_labels = None
depends_on = None

_ALLOWED = {"cash", "card", "wallet", "instapay", "mada"}


def upgrade() -> None:
    bind = op.get_bind()
    columns = {c["name"] for c in inspect(bind).get_columns("business_settings")}
    if "default_payment_method" not in columns:
        with op.batch_alter_table("business_settings") as batch_op:
            batch_op.add_column(
                sa.Column(
                    "default_payment_method",
                    sa.String(length=20),
                    nullable=False,
                    server_default="cash",
                )
            )
    # Backfill from the canonical JSON policy where one was ever saved.
    rows = bind.execute(
        sa.text("SELECT id, financial_rules FROM business_settings")
    ).fetchall()
    for row_id, stored in rows:
        method = "cash"
        if isinstance(stored, dict):
            candidate = str(stored.get("defaultPaymentMethod") or "cash").strip().lower()
            if candidate in _ALLOWED:
                method = candidate
        bind.execute(
            sa.text(
                "UPDATE business_settings SET default_payment_method = :m WHERE id = :id"
            ),
            {"m": method, "id": row_id},
        )


def downgrade() -> None:
    bind = op.get_bind()
    columns = {c["name"] for c in inspect(bind).get_columns("business_settings")}
    if "default_payment_method" in columns:
        with op.batch_alter_table("business_settings") as batch_op:
            batch_op.drop_column("default_payment_method")
