"""approval_events: one append-only decision log for every approval queue.

Until this revision a decision lived only in its domain row plus a generic
activity-log entry whose shape differs per endpoint. The approval center
needs one timeline per request, independent of which screen made the
decision, so every domain writes an event in the same transaction as the
decision it describes.

``kind`` + ``source_id`` identify the request (there is no single table to
point a foreign key at); ``from_status``/``to_status`` keep the move readable
even after the source row changes again.

Revision ID: apprev20261
Revises: hrhist20261
"""

from alembic import op
import sqlalchemy as sa

revision = "apprev20261"
down_revision = "hrhist20261"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "approval_events",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(length=30), nullable=False),
        sa.Column("source_id", sa.Integer(), nullable=False),
        sa.Column("action", sa.String(length=30), nullable=False),
        sa.Column("from_status", sa.String(length=30), nullable=True),
        sa.Column("to_status", sa.String(length=30), nullable=False),
        sa.Column("actor_id", sa.Integer(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("CURRENT_TIMESTAMP"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["actor_id"], ["users.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    # Matches the model's `index=True` on the primary key, like every other
    # table in the metadata, so autogenerate reports no drift.
    op.create_index("ix_approval_events_id", "approval_events", ["id"], unique=False)
    op.create_index(
        "ix_approval_events_kind_source_created",
        "approval_events",
        ["kind", "source_id", "created_at"],
        unique=False,
    )
    op.create_index(
        "ix_approval_events_actor_created",
        "approval_events",
        ["actor_id", "created_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_approval_events_actor_created", table_name="approval_events")
    op.drop_index("ix_approval_events_kind_source_created", table_name="approval_events")
    op.drop_index("ix_approval_events_id", table_name="approval_events")
    op.drop_table("approval_events")
