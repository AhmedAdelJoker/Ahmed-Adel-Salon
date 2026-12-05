"""Clean legacy text entity_ids in activity_logs.

Revision ID: p2a3b4c5d6e7
Revises: p1a2b3c4d5e6

Older writers stored month keys like "2026-10" in the integer `entity_id`
column. SQLite's type affinity accepted the text, and the first such row
then broke response validation for the entire audit listing (500 on
GET /activity-logs). The read schema now tolerates text defensively; this
migration nulls the non-numeric values it cannot reinterpret (the month
itself remains in each row's description/action context).

PostgreSQL's integer column could never hold these values, so the cleanup
is a no-op there. Downgrade is a no-op: the nulled keys are not recoverable
and the schema tolerance remains.
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "p2a3b4c5d6e7"
down_revision = "p1a2b3c4d5e6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "sqlite":
        return
    if "activity_logs" not in set(inspect(bind).get_table_names()):
        return
    columns = {col["name"] for col in inspect(bind).get_columns("activity_logs")}
    if "entity_id" not in columns:
        return
    op.execute(
        "UPDATE activity_logs SET entity_id = NULL "
        "WHERE typeof(entity_id) = 'text' AND entity_id GLOB '*[^0-9]*'"
    )


def downgrade() -> None:
    # One-way data cleanup; nothing to restore.
    pass
