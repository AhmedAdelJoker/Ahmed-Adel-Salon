"""Invoice approver trail: `invoices.approver_user_id`.

Revision ID: a9f1d5e6b7c2
Revises: t8e9f0a1b2c3

An invoice that needed a manager override (discount cap, shift close with a
discrepancy) recorded the approver's password check but never the approver.
This adds the nullable authorising user; endpoint code writes it. Rows
predating the trail keep NULL, which means "no recorded approver", never a
default user.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "a9f1d5e6b7c2"
down_revision = "t8e9f0a1b2c3"
branch_labels = None
depends_on = None

COLUMN = "approver_user_id"
FK_NAME = "fk_invoices_approver_user_id"


def _columns(bind, table_name: str) -> set[str]:
    return {column["name"] for column in inspect(bind).get_columns(table_name)}


def _foreign_keys(bind, table_name: str) -> set[str]:
    return {fk["name"] for fk in inspect(bind).get_foreign_keys(table_name)}


def upgrade() -> None:
    bind = op.get_bind()
    if "invoices" not in inspect(bind).get_table_names():
        return
    existing_columns = _columns(bind, "invoices")
    existing_fks = _foreign_keys(bind, "invoices")
    missing_column = COLUMN not in existing_columns
    missing_fk = FK_NAME not in existing_fks
    if missing_column or missing_fk:
        with op.batch_alter_table("invoices") as batch_op:
            if missing_column:
                batch_op.add_column(sa.Column(COLUMN, sa.Integer(), nullable=True))
            if missing_fk:
                batch_op.create_foreign_key(FK_NAME, "users", [COLUMN], ["id"])


def downgrade() -> None:
    bind = op.get_bind()
    if "invoices" not in inspect(bind).get_table_names():
        return
    existing_columns = _columns(bind, "invoices")
    existing_fks = _foreign_keys(bind, "invoices")
    with op.batch_alter_table("invoices") as batch_op:
        if FK_NAME in existing_fks:
            batch_op.drop_constraint(FK_NAME, type_="foreignkey")
        if COLUMN in existing_columns:
            batch_op.drop_column(COLUMN)
