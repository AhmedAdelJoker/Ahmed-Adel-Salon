"""cashbox monthly statements (approval snapshots)

Revision ID: d4e6f8a2b1c3
Revises: b2c4d6e8f0a2
Create Date: 2026-11-20 13:30:00.000000
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "d4e6f8a2b1c3"
down_revision: Union[str, None] = "b2c4d6e8f0a2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # `ensure_runtime_schema()` runs `create_all` at startup, so a SQLite
    # database that already booted the new code has the table before Alembic
    # reaches this revision. Creating it again would abort the upgrade.
    if sa.inspect(op.get_bind()).has_table("cashbox_month_closures"):
        return

    op.create_table(
        "cashbox_month_closures",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("year", sa.Integer(), nullable=False),
        sa.Column("month", sa.Integer(), nullable=False),
        sa.Column("opening_balance", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("total_in", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("total_out", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("closing_balance", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("cash_in", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("cash_out", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("non_cash_in", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("non_cash_out", sa.Numeric(14, 2), nullable=False, server_default="0"),
        sa.Column("transaction_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("notes", sa.String(length=500), nullable=True),
        sa.Column("snapshot", sa.JSON(), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("approved_by_user_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.ForeignKeyConstraint(["approved_by_user_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "year", "month", name="uq_cashbox_month_closures_year_month"
        ),
    )
    op.create_index(
        "ix_cashbox_month_closures_id", "cashbox_month_closures", ["id"], unique=False
    )
    op.create_index(
        "ix_cashbox_month_closures_year", "cashbox_month_closures", ["year"], unique=False
    )
    op.create_index(
        "ix_cashbox_month_closures_month", "cashbox_month_closures", ["month"], unique=False
    )


def downgrade() -> None:
    if not sa.inspect(op.get_bind()).has_table("cashbox_month_closures"):
        return
    op.drop_index("ix_cashbox_month_closures_month", table_name="cashbox_month_closures")
    op.drop_index("ix_cashbox_month_closures_year", table_name="cashbox_month_closures")
    op.drop_index("ix_cashbox_month_closures_id", table_name="cashbox_month_closures")
    op.drop_table("cashbox_month_closures")
