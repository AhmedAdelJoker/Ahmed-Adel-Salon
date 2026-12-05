"""Enforce the settings singletons in the database (CHECK id = 1).

Revision ID: b1c2d3e4f5a6
Revises: m1a2b3c4d5e6

`business_settings` and `shop_settings` are each exactly one row by design;
every reader does `.first()`. Nothing in the schema prevented a second row,
which would make behavior depend on storage order. The models carry the same
constraint; creation sites pin id=1 explicitly.
"""

from alembic import op

revision = "b1c2d3e4f5a6"
down_revision = "m1a2b3c4d5e6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("business_settings", schema=None) as batch_op:
        batch_op.create_check_constraint(
            "ck_business_settings_singleton", "id = 1"
        )
    with op.batch_alter_table("shop_settings", schema=None) as batch_op:
        batch_op.create_check_constraint(
            "ck_shop_settings_singleton", "id = 1"
        )


def downgrade() -> None:
    with op.batch_alter_table("business_settings", schema=None) as batch_op:
        batch_op.drop_constraint("ck_business_settings_singleton", type_="check")
    with op.batch_alter_table("shop_settings", schema=None) as batch_op:
        batch_op.drop_constraint("ck_shop_settings_singleton", type_="check")
