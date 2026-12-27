"""drop employee_time_off (drain, then drop)

Revision ID: droptimeoff20261
Revises: apppause20261
Create Date: 2026-12-19

Two leave systems grew in this codebase. The legacy one
(`employee_time_off`: a single day per row, no type, no approval) had two
writers — the barber self-service `/barber/time-off` and the manager
`/barber-availability/time-off` — both retired once the supported system
(`leave_requests`: ranges, typed kinds, manager approval, overlap-checked)
became the only door on /barber/requests.

This migration is the last step, and it is also the backfill, so a database
that never ran `scripts/backfill_time_off_to_leaves.py` is still safe:

1. Every legacy day becomes an **approved** one-day leave request (a day
   already taken is a day the shop allowed — it is not re-opened as
   "pending"), deduped on (employee_id, start_date) so a database that DID
   run the script is not double-imported.
2. The table is dropped.

Readers were migrated in the same change: attendance, the presence board,
HR stats and the booking scheduler now read approved leave requests (the
scheduler previously consulted only this table, which would have left a
barber on approved vacation bookable once the writers stopped).

Downgrade recreates an EMPTY table; drained rows are not restored (they
live on as leave requests).
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'droptimeoff20261'
down_revision: Union[str, None] = 'apppause20261'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "employee_time_off" not in inspector.get_table_names():
        return

    rows = bind.execute(
        sa.text(
            "SELECT employee_id, off_date, reason FROM employee_time_off "
            "ORDER BY employee_id, off_date"
        )
    ).fetchall()

    existing = {
        (row[0], row[1])
        for row in bind.execute(
            sa.text("SELECT employee_id, start_date FROM leave_requests")
        ).fetchall()
    }

    for employee_id, off_date, reason in rows:
        if (employee_id, off_date) in existing:
            continue
        bind.execute(
            sa.text(
                "INSERT INTO leave_requests "
                "(employee_id, type, start_date, end_date, reason, status, created_at) "
                "VALUES (:employee_id, 'vacation', :off_date, :off_date, :reason, "
                "'approved', CURRENT_TIMESTAMP)"
            ),
            {
                "employee_id": employee_id,
                "off_date": off_date,
                "reason": reason,
            },
        )
        existing.add((employee_id, off_date))

    op.drop_table("employee_time_off")


def downgrade() -> None:
    op.create_table(
        "employee_time_off",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("employee_id", sa.Integer(), nullable=False),
        sa.Column("off_date", sa.Date(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(["employee_id"], ["employees.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_employee_time_off_date_employee",
        "employee_time_off",
        ["off_date", "employee_id"],
    )
    op.create_index(
        "uq_employee_time_off_employee_date",
        "employee_time_off",
        ["employee_id", "off_date"],
        unique=True,
    )
