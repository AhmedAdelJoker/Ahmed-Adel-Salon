"""appointment timer pause state

Revision ID: apppause20261
Revises: apptips20261
Create Date: 2026-12-18

The barber workstation's pause button only flipped a local React state
variable. On any reload the elapsed time was recomputed from
`appointments.started_at`, so the pause was forgotten and the barber was
shown a timer that had silently absorbed the minutes they had stepped away
(BWS-05).

Pause is now server state on the appointment row itself, which is the only
place a page refresh cannot lose:

* `timer_paused_at` -- set while paused, NULL while running. The invariant
  is "set iff the timer is not counting".
* `timer_paused_ms` -- accumulated paused milliseconds, floor-rounded on
  each resume, because a single service can be paused more than once.

`started_at` is deliberately left alone: it is the record of when work
began, and resetting it would rewrite history rather than pause a clock.
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'apppause20261'
down_revision: Union[str, None] = 'apptips20261'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # batch_alter_table for SQLite: prior to SQLite 3.35 `ALTER TABLE` cannot
    # add a column, and Alembic needs the batch wrapper to fall back to
    # table-rebuild mode on an older driver. The same statement works
    # unchanged on PostgreSQL.
    with op.batch_alter_table("appointments") as batch:
        batch.add_column(
            sa.Column("timer_paused_at", sa.DateTime(timezone=True), nullable=True)
        )
        batch.add_column(
            sa.Column(
                "timer_paused_ms",
                sa.Integer(),
                nullable=False,
                server_default="0",
            )
        )


def downgrade() -> None:
    with op.batch_alter_table("appointments") as batch:
        batch.drop_column("timer_paused_ms")
        batch.drop_column("timer_paused_at")