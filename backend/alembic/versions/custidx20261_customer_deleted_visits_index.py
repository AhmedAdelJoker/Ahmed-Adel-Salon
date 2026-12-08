"""Customer indexes the models declare but the history never created.

`GET /customers?segment=vip|regular|new` and the stats aggregates filter
`is_deleted = false` and then a visits_count range; the single-column
`ix_customers_visits` cannot serve both predicates, so the planner falls
back to filtering every active row.

The last two indexes were already reported as drift by `alembic check`
(`customers.created_at` and `(is_deleted, created_at)`): the model declares
them, fresh `create_all` databases get them, and migrated ones never did.
They belong to the same table, so they are fixed here instead of in another
one-index migration.

Revision ID: custidx20261
Revises: 1a2b3c4d5e6f
"""

from alembic import op

revision = "custidx20261"
down_revision = "1a2b3c4d5e6f"
branch_labels = None
depends_on = None


_INDEXES = (
    "ix_customers_deleted_visits",
    "ix_customers_created_at",
    "ix_customers_is_deleted_created_at",
)


def upgrade() -> None:
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_customers_deleted_visits "
        "ON customers (is_deleted, visits_count)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_customers_created_at "
        "ON customers (created_at)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_customers_is_deleted_created_at "
        "ON customers (is_deleted, created_at)"
    )


def downgrade() -> None:
    # The last two predate this migration as declared model indexes; dropping
    # them on a downgrade would take away indexes the schema expects. Only the
    # index this revision actually introduced is removed.
    op.execute("DROP INDEX IF EXISTS ix_customers_deleted_visits")
