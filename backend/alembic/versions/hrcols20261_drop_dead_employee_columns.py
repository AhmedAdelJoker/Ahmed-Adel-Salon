"""Drop dead employee columns: work_hours_json and the allow_* aliases.

Audit (Dec 2026): `work_hours_json` had no reader anywhere (schedule truth
is `employee_working_hours`). `allow_online_booking` /
`allow_walk_in_assignment` were legacy aliases of `show_in_booking` /
`show_in_pos` that no UI ever wrote — their only reader, the booking
scheduler, now filters on the canonical switches, so the aliases held stale
defaults, not owner intent. `work_days_json` stays: it is the absence
service's fallback for employees the working-hours backfill could not reach.

Inspect-first like the cutover migrations: a database built by `create_all`
from a newer model already lacks these columns and must not fail here.

Revision ID: hrcols20261
Revises: apprev20261
"""

from alembic import op
from sqlalchemy import inspect


revision = "hrcols20261"
down_revision = "apprev20261"
branch_labels = None
depends_on = None


_DROPPED = ("work_hours_json", "allow_online_booking", "allow_walk_in_assignment")


def upgrade() -> None:
    columns = {c["name"] for c in inspect(op.get_bind()).get_columns("employees")}
    for name in _DROPPED:
        if name in columns:
            op.drop_column("employees", name)


def downgrade() -> None:
    import sqlalchemy as sa

    columns = {c["name"] for c in inspect(op.get_bind()).get_columns("employees")}
    if "work_hours_json" not in columns:
        op.add_column("employees", sa.Column("work_hours_json", sa.JSON(), nullable=True))
    if "allow_online_booking" not in columns:
        op.add_column(
            "employees",
            sa.Column("allow_online_booking", sa.Boolean(), nullable=False, server_default=sa.true()),
        )
    if "allow_walk_in_assignment" not in columns:
        op.add_column(
            "employees",
            sa.Column("allow_walk_in_assignment", sa.Boolean(), nullable=False, server_default=sa.true()),
        )
